// ==UserScript==
// @name         TSI AUCA EduPage Helper — потери баллов, взвешенный GPA, Diff-трекер и расчёт цели
// @namespace    https://tsiauca.edupage.org/
// @version      3.2.3
// @updateURL    https://raw.githubusercontent.com/rdt13583-byte/tsi-auca-helper/main/edupage-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/rdt13583-byte/tsi-auca-helper/main/edupage-helper.user.js
// @description  Автоматически раскрывает скрытые оценки, строго фильтрует только корневые предметы (с кнопкой +/−), ограничивает максимум 100 баллами, отслеживает новые оценки (Diff) и считает баллы до целевой буквы.
// @match        https://tsiauca.edupage.org/*
// @run-at       document-idle
// @grant        GM_addStyle
// @grant        GM_setClipboard
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;

// Правила определения кредитов по умолчанию (порядок важен: более точные совпадения выше)
  const PRESET_CREDITS = [
    { re: /иностранный\s+язык/i, credits: 6 },
    { re: /математика/i, credits: 6 },
    { re: /информатика/i, credits: 3 },
    { re: /физика/i, credits: 3 },
    { re: /всемирная\s+история\s+искусств/i, credits: 1.5 },
    { re: /(всемирная|всеобщая)\s+история/i, credits: 1.5 },
    { re: /(кыргыз\s+тили|кыргызский\s+язык)/i, credits: 1.5 },
    { re: /география/i, credits: 1.5 },
    { re: /основы\s+креативного\s+и\s+критического\s+мышления/i, credits: 1.5 },
    { re: /русский\s+язык/i, credits: 1.5 },
    { re: /химия/i, credits: 1.5 },
    { re: /история\s+кыргызстана/i, credits: 1 },
    { re: /(кыргыз\s+адабияты|кыргызская\s+литература)/i, credits: 1 },
    { re: /русская\s+литература/i, credits: 1 },
    { re: /биология/i, credits: 1 },
    { re: /граждановедение/i, credits: 1 },
    { re: /(нвп|начальная\s+военная\s+подготовка)/i, credits: 0.5 },
  ];

  // Правила определения кредитов по умолчанию (порядок важен: более точные совпадения выше)
  const PRESET_CREDITS = [
    { re: /всемирная\s+история\s+искусств/i, credits: 1.5 },
    { re: /(всемирная|всеобщая)\s+история/i, credits: 1.5 },
    { re: /(кыргыз\s+адабияты|кыргызская\s+литература)/i, credits: 1 },
    { re: /(кыргыз\s+тили|кыргызский\s+язык)/i, credits: 1.5 },
    { re: /биология/i, credits: 1 },
    { re: /география/i, credits: 1.5 },
    { re: /информатика/i, credits: 3 },
    { re: /основы\s+креативного\s+и\s+критического\s+мышления/i, credits: 1.5 },
    { re: /математика/i, credits: 6 },
    { re: /(нвп|начальная\s+военная\s+подготовка)/i, credits: 0.5 },
    { re: /русский\s+язык/i, credits: 1.5 },
    { re: /физика/i, credits: 3 },
    { re: /химия/i, credits: 1.5 },
  ];

  // Шкала оценок строго по силлабусу TSI AUCA
  const GRADE_SCALE = [
    { min: 93, letter: 'A', gpa: 4.0 },
    { min: 90, letter: 'A-', gpa: 3.7 },
    { min: 87, letter: 'B+', gpa: 3.3 },
    { min: 83, letter: 'B', gpa: 3.0 },
    { min: 80, letter: 'B-', gpa: 2.7 },
    { min: 77, letter: 'C+', gpa: 2.3 },
    { min: 73, letter: 'C', gpa: 2.0 },
    { min: 70, letter: 'C-', gpa: 1.7 },
    { min: 67, letter: 'D+', gpa: 1.3 },
    { min: 63, letter: 'D', gpa: 1.0 },
    { min: 60, letter: 'D-', gpa: 0.7 },
    { min: 0, letter: 'F', gpa: 0.0 },
  ];

  let isUpdating = false;
  let isExpanding = false;
  let latestSubjects = [];
  let lastDataSignature = '';
  let hideMiddleGrades = loadBoolState(CONFIG.hideGradesKey, false);
  let sortByLostDesc = loadBoolState(CONFIG.sortByLostKey, true);

  function log() {
    if (CONFIG.debug) console.log.apply(console, ['[edupage-exact]'].concat([].slice.call(arguments)));
  }

  function loadBoolState(key, defaultVal) {
    try {
      const val = localStorage.getItem(key);
      if (val === null) return defaultVal;
      return val === '1';
    } catch (e) {
      return defaultVal;
    }
  }

  function saveBoolState(key, val) {
    try {
      localStorage.setItem(key, val ? '1' : '0');
    } catch (e) {
      /* ignore */
    }
  }

  function loadJsonMap(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveJsonMap(key, map) {
    try {
      localStorage.setItem(key, JSON.stringify(map));
    } catch (e) {
      /* ignore */
    }
  }

  function loadCreditsMap() {
    return loadJsonMap(CONFIG.storageKey) || {};
  }

  function setSubjectCredits(title, credits) {
    const map = loadCreditsMap();
    map[title] = credits;
    saveJsonMap(CONFIG.storageKey, map);
  }

  function loadSimGradesMap() {
    return loadJsonMap(CONFIG.simGradesKey) || {};
  }

  function setSubjectSimGrade(title, letter) {
    const map = loadSimGradesMap();
    if (!letter) {
      delete map[title];
    } else {
      map[title] = letter;
    }
    saveJsonMap(CONFIG.simGradesKey, map);
  }

  function clearAllSimGrades() {
    saveJsonMap(CONFIG.simGradesKey, {});
  }

  function loadSnapshot() {
    return loadJsonMap(CONFIG.snapshotKey);
  }

  function saveSnapshotFromSubjects(subjects) {
    const items = {};
    let weightedReal = 0;
    let totalCredits = 0;

    for (let i = 0; i < subjects.length; i++) {
      const s = subjects[i];
      items[s.title] = {
        earned: s.earned,
        max: s.max,
        rawEarned: s.rawEarned,
        rawMax: s.rawMax,
        letter: s.currentGrade.letter,
      };
      const cr = Number(s.credits) || 0;
      if (cr > 0) {
        weightedReal += s.currentGrade.gpa * cr;
        totalCredits += cr;
      }
    }

    const snap = {
      savedAt: Date.now(),
      realGpa: totalCredits > 0 ? weightedReal / totalCredits : 0,
      items: items,
    };
    saveJsonMap(CONFIG.snapshotKey, snap);
    return snap;
  }

  function formatSnapDate(ts) {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      return d.toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch (e) {
      return '';
    }
  }

  function getGradeByLetter(letter) {
    if (!letter) return null;
    for (let i = 0; i < GRADE_SCALE.length; i++) {
      if (GRADE_SCALE[i].letter === letter) return GRADE_SCALE[i];
    }
    return null;
  }

  function getSubjectCredits(title, savedMap) {
    if (Object.prototype.hasOwnProperty.call(savedMap, title)) {
      const val = Number(savedMap[title]);
      if (Number.isFinite(val) && val >= 0) return val;
    }
    const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < PRESET_CREDITS.length; i++) {
      if (PRESET_CREDITS[i].re.test(cleanTitle)) {
        return PRESET_CREDITS[i].credits;
      }
    }
    return CONFIG.defaultCredits;
  }

  function parseNum(raw) {
    if (raw == null) return null;
    const cleaned = String(raw)
      .replace(/[\u00a0\u202f]/g, '')
      .replace(',', '.')
      .trim();
    const m = cleaned.match(/^-?\d+(?:\.\d+)?$/);
    if (!m) return null;
    const val = parseFloat(m[0]);
    return Number.isFinite(val) ? val : null;
  }

  function fmt(n, digits) {
    if (digits === undefined) digits = 2;
    if (n == null || !Number.isFinite(n)) return '0';
    const factor = Math.pow(10, digits);
    const rounded = Math.round(n * factor) / factor;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits).replace(/\.?0+$/, '');
  }

  function getGradeInfo(percent) {
    const p = Math.max(0, Math.min(100, percent));
    for (let i = 0; i < GRADE_SCALE.length; i++) {
      if (p >= GRADE_SCALE[i].min - 1e-6) return GRADE_SCALE[i];
    }
    return GRADE_SCALE[GRADE_SCALE.length - 1];
  }

  function getLossStyle(lost) {
    if (lost <= 0.005) {
      return {
        bg: '#dcfce7',
        text: '#166534',
        border: '#86efac',
        inlineText: '#166534',
        isBlack: false,
      };
    }
    if (lost > CONFIG.criticalLossThreshold) {
      return {
        bg: '#111827',
        text: '#ffffff',
        border: '#000000',
        inlineText: '#000000',
        isBlack: true,
      };
    }
    const ratio = Math.min(1, lost / CONFIG.criticalLossThreshold);
    const bgLightness = Math.round(96 - ratio * 42);
    const borderLightness = Math.round(86 - ratio * 46);
    const textColor = ratio > 0.65 ? '#ffffff' : '#991b1b';
    const inlineRed = 'hsl(0, 84%, ' + Math.round(48 - ratio * 22) + '%)';

    return {
      bg: 'hsl(0, 85%, ' + bgLightness + '%)',
      text: textColor,
      border: 'hsl(0, 80%, ' + borderLightness + '%)',
      inlineText: inlineRed,
      isBlack: false,
    };
  }

  function parseCellScore(cellText) {
    const clean = String(cellText || '')
      .replace(/[\u00a0\u202f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const m = clean.match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
    if (!m) return null;

    const earned = parseNum(m[1]);
    const max = parseNum(m[2]);

    if (earned === null || max === null || max <= 0 || earned < 0) return null;
    return { earned: earned, max: max };
  }

  function extractCleanNodeText(node) {
    if (!node) return '';
    let out = '';
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
      acceptNode: function (textNode) {
        const parent = textNode.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('[data-ep-ui="1"], button, script, style')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let cur;
    while ((cur = walker.nextNode())) {
      out += cur.nodeValue + '\n';
    }
    return out;
  }

  function getMainGradesTable() {
    const tables = document.querySelectorAll('table');
    for (let t = 0; t < tables.length; t++) {
      const table = tables[t];
      if (table.closest('[data-ep-ui="1"]')) continue;
      if (table.parentElement && table.parentElement.closest('table')) continue;
      const headerText = (table.querySelector('tr') ? table.querySelector('tr').textContent : '').toLowerCase();
      if (/subject|предмет/.test(headerText)) {
        return table;
      }
    }
    for (let t = 0; t < tables.length; t++) {
      const table = tables[t];
      if (table.closest('[data-ep-ui="1"]')) continue;
      if (table.parentElement && table.parentElement.closest('table')) continue;
      return table;
    }
    return null;
  }

  function findHiddenGradeToggles() {
    const toggles = [];
    const table = getMainGradesTable();
    if (!table) return toggles;

    const SHOW_RE = /(?:^|[<\s\u2039\u00ab])(показ|show|zobraz|více|viac)/i;
    const HIDE_RE = /(скр|hide|skry)/i;

    const trs = table.querySelectorAll(':scope > tbody > tr, :scope > tr');
    for (let r = 0; r < trs.length; r++) {
      const tr = trs[r];
      if (tr.closest('[data-ep-ui="1"]')) continue;
      const cells = tr.querySelectorAll(':scope > td');
      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c];
        const candidates = [cell].concat(Array.from(cell.querySelectorAll('a, button, span, div')));
        for (let k = 0; k < candidates.length; k++) {
          const el = candidates[k];
          if (el.getAttribute('data-ep-expanded') === '1') continue;

          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
          const titleAttr = (el.getAttribute('title') || '').trim();
          const combined = txt + ' ' + titleAttr;

          if (txt.length <= 25 && SHOW_RE.test(combined) && !HIDE_RE.test(combined)) {
            toggles.push(el);
            break;
          }
        }
      }
    }
    return toggles;
  }

  function expandHiddenGrades() {
    if (isExpanding) return;
    isExpanding = true;

    let round = 0;
    const maxRounds = 6;

    function step() {
      round++;
      const toggles = findHiddenGradeToggles();
      if (!toggles.length || round > maxRounds) {
        isExpanding = false;
        return;
      }

      log('Раскрываю скрытые столбцы оценок (раунд ' + round + '):', toggles.length);
      for (let i = 0; i < toggles.length; i++) {
        const el = toggles[i];
        el.setAttribute('data-ep-expanded', '1');
        try {
          el.click();
          const parentTd = el.closest('td, th');
          if (parentTd && parentTd !== el) parentTd.click();
        } catch (e) {
          /* ignore */
        }
      }

      setTimeout(function () {
        lastDataSignature = '';
        run(true);
        step();
      }, 300);
    }

    step();
  }

  // Расчёт необходимых баллов из остатка до 100 для достижения целевой буквы
  function calcTargetRequirement(subj, targetGrade) {
    if (!targetGrade) return null;
    const targetMin = targetGrade.min;
    const neededFromRemaining = Math.max(0, targetMin - subj.earned);
    const rem = subj.remainingTo100;

    if (neededFromRemaining <= 0.005) {
      return {
        status: 'achieved',
        text: '✅ Цель ' + targetGrade.letter + ' (' + targetMin + ') уже набрана',
      };
    }

    if (neededFromRemaining > rem + 0.005) {
      return {
        status: 'impossible',
        text: '🚫 Цель ' + targetGrade.letter + ' (' + targetMin + ') недостижима (макс. потолок ' + fmt(subj.maxPossibleFinal) + ')',
      };
    }

    const reqPct = rem > 0 ? (neededFromRemaining / rem) * 100 : 100;
    return {
      status: reqPct > 90 ? 'hard' : 'ok',
      needed: neededFromRemaining,
      remaining: rem,
      reqPct: reqPct,
      text: '🎯 Для ' + targetGrade.letter + ' (' + targetMin + '): нужно ' + fmt(neededFromRemaining) + ' из ' + fmt(rem) + ' ост. б. (' + fmt(reqPct, 0) + '%)',
    };
  }

  // Строгая проверка, является ли строка корневым предметом EduPage
  function isRootSubjectRow(firstTd, title) {
    const clean = String(title || '').replace(/\s+/g, ' ').trim();
    if (!clean) return false;

    // 1. Жёстко отсекаем любые модули, рубежные контроли, экзамены и подстроки
    if (/(?:^|[\s(])(модул[ьяеи]|module|рубеж|итог|семестр|semester|текущ|экзамен|exam|зач[её]т)/i.test(clean)) {
      return false;
    }

    // 2. У корневых предметов в первой ячейке EduPage всегда есть элемент раскрытия дерева (+ / −)
    // Проверяем как текстовый маркер "+ " в начале ячейки, так и DOM-элемент кнопки/иконки раскрытия
    const fullTdText = (firstTd.textContent || '').replace(/\s+/g, ' ').trim();
    const hasPlusMinusChar = /^[+\-−]\s*\S/.test(fullTdText);
    const hasExpandControl = Boolean(
      firstTd.querySelector('[class*="plus"], [class*="minus"], [class*="expand"], [class*="tree"], [onclick], a, button')
    );

    return hasPlusMinusChar || hasExpandControl;
  }

  function parseSubjectRows() {
    const subjects = [];
    const seenTitles = new Set();
    const savedCredits = loadCreditsMap();
    const savedSimGrades = loadSimGradesMap();
    const table = getMainGradesTable();
    if (!table) return subjects;

    const trs = table.querySelectorAll(':scope > tbody > tr, :scope > tr');
    for (let r = 0; r < trs.length; r++) {
      const tr = trs[r];
      if (tr.closest('[data-ep-ui="1"]')) continue;
      if (tr.querySelector('th') && !tr.querySelector('td')) continue;

      const tds = tr.querySelectorAll(':scope > td');
      if (tds.length < 2) continue;

      const rawFirst = extractCleanNodeText(tds[0]).trim();
      if (!rawFirst || /макс\.\s*число\s*баллов|max\.\s*points/i.test(rawFirst)) continue;

      const titleLines = rawFirst
        .split('\n')
        .map(function (s) {
          return s.replace(/\s+/g, ' ').trim();
        })
        .filter(Boolean);

      let title = (titleLines[0] || '').replace(/^[+\-−]\s*/, '').trim();
      if (titleLines[0] === '+' || titleLines[0] === '-' || titleLines[0] === '−') {
        title = (titleLines[1] || '').trim();
      }

      if (!isRootSubjectRow(tds[0], title)) continue;
      if (seenTitles.has(title)) continue;

      let rawEarned = 0;
      let rawMax = 0;
      let count = 0;
      let hasHidden = false;

      for (let c = 1; c < tds.length; c++) {
        const tdText = extractCleanNodeText(tds[c]);
        if (/показ|show/i.test(tdText)) {
          hasHidden = true;
        }
        const score = parseCellScore(tdText);
        if (score) {
          rawEarned += score.earned;
          rawMax += score.max;
          count++;
        }
      }

      if (count > 0 && rawMax > 0) {
        seenTitles.add(title);

        const isCappedAt100 = rawMax > CONFIG.semesterMaxPoints;
        const effectiveMax = isCappedAt100 ? CONFIG.semesterMaxPoints : rawMax;
        const effectiveEarned = Math.min(CONFIG.semesterMaxPoints, rawEarned);

        const lost = Math.max(0, effectiveMax - effectiveEarned);
        const remainingTo100 = Math.max(0, CONFIG.semesterMaxPoints - effectiveMax);
        const currentPct = (effectiveEarned / effectiveMax) * 100;
        const maxPossibleFinal = Math.max(0, CONFIG.semesterMaxPoints - lost);

        const currentGrade = getGradeInfo(currentPct);
        const ceilingGrade = getGradeInfo(maxPossibleFinal);
        const credits = getSubjectCredits(title, savedCredits);

        const simLetter = savedSimGrades[title] || '';
        const simGrade = getGradeByLetter(simLetter);
        const effectiveGrade = simGrade || currentGrade;

        subjects.push({
          title: title,
          earned: effectiveEarned,
          max: effectiveMax,
          rawEarned: rawEarned,
          rawMax: rawMax,
          isCappedAt100: isCappedAt100,
          lost: lost,
          remainingTo100: remainingTo100,
          currentPct: currentPct,
          maxPossibleFinal: maxPossibleFinal,
          currentGrade: currentGrade,
          ceilingGrade: ceilingGrade,
          simLetter: simGrade ? simGrade.letter : '',
          simGrade: simGrade,
          effectiveGrade: effectiveGrade,
          credits: credits,
          hasHidden: hasHidden,
          diffEarned: 0,
          diffMax: 0,
          isNewSubject: false,
          tr: tr,
          tds: tds,
          notesTd: tds[tds.length - 1],
        });
      }
    }

    // Сравниваем с сохранённым снимком (Diff-трекер)
    let snap = loadSnapshot();
    const anyHiddenStill = subjects.some(function (s) { return s.hasHidden; });
    if (!snap && subjects.length > 0 && !anyHiddenStill) {
      snap = saveSnapshotFromSubjects(subjects);
    }

    if (snap && snap.items) {
      for (let i = 0; i < subjects.length; i++) {
        const s = subjects[i];
        const prev = snap.items[s.title];
        if (!prev) {
          s.isNewSubject = true;
        } else {
          const dEarned = s.earned - Number(prev.earned || 0);
          const dMax = s.max - Number(prev.max || 0);
          if (Math.abs(dEarned) > 0.005) s.diffEarned = dEarned;
          if (Math.abs(dMax) > 0.005) s.diffMax = dMax;
        }
      }
    }

    return subjects;
  }

  function applyMiddleGradesVisibility(subjects) {
    const table = getMainGradesTable();
    if (table) {
      if (hideMiddleGrades) {
        table.classList.add('ep-hide-middle-grades');
      } else {
        table.classList.remove('ep-hide-middle-grades');
      }
    }

    for (let i = 0; i < subjects.length; i++) {
      const subj = subjects[i];
      const tds = subj.tds;
      if (!tds || tds.length < 2) continue;

      for (let c = 1; c < tds.length - 1; c++) {
        if (hideMiddleGrades) {
          tds[c].classList.add('ep-middle-cell-hidden');
        } else {
          tds[c].classList.remove('ep-middle-cell-hidden');
        }
      }

      if (tds.length === 2) {
        if (hideMiddleGrades) {
          tds[1].classList.add('ep-single-cell-compact');
        } else {
          tds[1].classList.remove('ep-single-cell-compact');
        }
      }
    }
  }

  function makeSignature(subjects) {
    const snap = loadSnapshot();
    const snapTs = snap ? String(snap.savedAt || 0) : '0';
    return subjects
      .map(function (s) {
        return s.title + ':' + s.rawEarned + '/' + s.rawMax + ':' + s.credits + ':' + s.simLetter + ':' + (s.hasHidden ? '1' : '0');
      })
      .join('|') + '|hide:' + (hideMiddleGrades ? '1' : '0') + '|sort:' + (sortByLostDesc ? '1' : '0') + '|snap:' + snapTs;
  }

  function calculateGpaStats(subjects) {
    let weightedReal = 0;
    let weightedEffective = 0;
    let weightedCeiling = 0;
    let totalCredits = 0;
    let simCount = 0;
    let changedSubjectsCount = 0;

    for (let i = 0; i < subjects.length; i++) {
      const cr = Number(subjects[i].credits) || 0;
      if (subjects[i].simGrade) simCount++;
      if (Math.abs(subjects[i].diffEarned) > 0.005 || Math.abs(subjects[i].diffMax) > 0.005 || subjects[i].isNewSubject) {
        changedSubjectsCount++;
      }
      if (cr > 0) {
        weightedReal += subjects[i].currentGrade.gpa * cr;
        weightedEffective += subjects[i].effectiveGrade.gpa * cr;
        weightedCeiling += subjects[i].ceilingGrade.gpa * cr;
        totalCredits += cr;
      }
    }

    const snap = loadSnapshot();
    const prevRealGpa = snap && typeof snap.realGpa === 'number' ? snap.realGpa : null;

    if (totalCredits <= 0) {
      return {
        realGpa: 0,
        effectiveGpa: 0,
        ceilingGpa: 0,
        totalCredits: 0,
        simCount: simCount,
        changedSubjectsCount: changedSubjectsCount,
        prevRealGpa: prevRealGpa,
      };
    }

    return {
      realGpa: weightedReal / totalCredits,
      effectiveGpa: weightedEffective / totalCredits,
      ceilingGpa: weightedCeiling / totalCredits,
      totalCredits: totalCredits,
      simCount: simCount,
      changedSubjectsCount: changedSubjectsCount,
      prevRealGpa: prevRealGpa,
    };
  }

  function buildStudentMentorPrompt(subjects) {
    const stats = calculateGpaStats(subjects);
    let totalEarned = 0;
    let totalMax = 0;
    let totalLost = 0;

    for (let i = 0; i < subjects.length; i++) {
      totalEarned += subjects[i].earned;
      totalMax += subjects[i].max;
      totalLost += subjects[i].lost;
    }

    const sortedByLoss = subjects.slice().sort(function (a, b) {
      if (Math.abs(b.lost - a.lost) > 0.005) return b.lost - a.lost;
      return b.credits - a.credits;
    });

    const subjectLines = sortedByLoss.map(function (s, idx) {
      let statusFlag = '🟢 БЕЗ ПОТЕРЬ';
      if (s.lost > CONFIG.criticalLossThreshold) {
        statusFlag = '⚫ КРИТИЧЕСКИЙ ПОРОГ (>40 потерь, потолок ниже 60 — риск F)';
      } else if (s.lost >= 25) {
        statusFlag = '🔴 ОПАСНАЯ ЗОНА (близко к 40)';
      } else if (s.lost > 0) {
        statusFlag = '🟡 ЕСТЬ ПОТЕРИ';
      }

      const gpaGap = (s.ceilingGrade.gpa - s.effectiveGrade.gpa) * s.credits;
      const weightNote = s.credits > 0
        ? 'вес: **' + fmt(s.credits) + ' кр.** (потенциал прироста: +' + fmt(gpaGap) + ' кр.-баллов)'
        : 'вес: **0 кр.** (не влияет на GPA)';

      const capNote = s.isCappedAt100
        ? ' [бонус-режим: сумма работ ' + fmt(s.rawEarned) + '/' + fmt(s.rawMax) + ', учтено ' + fmt(s.earned) + '/100]'
        : '';

      const diffNote = Math.abs(s.diffEarned) > 0.005
        ? ' | новое с последнего визита: ' + (s.diffEarned > 0 ? '+' : '') + fmt(s.diffEarned) + ' б.'
        : '';

      let simNote = '';
      if (s.simGrade) {
        const req = calcTargetRequirement(s, s.simGrade);
        simNote = ' | **ЦЕЛЬ/СИМУЛЯЦИЯ: ' + s.simGrade.letter + ' (' + s.simGrade.gpa.toFixed(1) + ')** (' + (req ? req.text : '') + ')';
      }

      return (
        (idx + 1) +
        '. **' + s.title + '** [' + weightNote + '] — потеряно: **-' + fmt(s.lost) + ' б.** | ' +
        'набрано: ' + fmt(s.earned) + '/' + fmt(s.max) + capNote +
        ' (' + fmt(s.currentPct, 1) + '%, тек. оценка: ' + s.currentGrade.letter + ' / ' + s.currentGrade.gpa.toFixed(1) + ')' + diffNote + simNote + ' | ' +
        'осталось разыграть до 100: ' + fmt(s.remainingTo100) + ' б. | ' +
        'потолок: ' + fmt(s.maxPossibleFinal) + '/100 (' + s.ceilingGrade.letter + ') — ' + statusFlag
      );
    }).join('\n');

    const simHeaderNote = stats.simCount > 0
      ? ' (с учётом ручной цели/симуляции по ' + stats.simCount + ' предм.; реальный текущий без симуляции: **' + stats.realGpa.toFixed(2) + '**)'
      : '';

    return [
      'Действуй как опытный академический ментор и стратег по обучению для студента университета (AUCA / TSI). Моя цель — не просто паниковать из-за оценок, а выстроить чёткую стратегию с учётом веса (кредитов) каждого предмета, понять, какие дисциплины спасать в первую очередь, и как вытянуть максимальный взвешенный GPA до конца семестра.',
      '',
      'Ниже моя актуальная сводка успеваемости (шкала оценок: A = 93–100, A- = 90–92.99, B+ = 87–89.99, B = 83–86.99, B- = 80–82.99, C+ = 77–79.99, C = 73–76.99, C- = 70–72.99, D+ = 67–69.99, D = 63–66.99, D- = 60–62.99, F = 0–59.99; максимум по предмету ограничен 100 баллами, дополнительные баллы сверх 100 перекрывают прежние потери; итоговые потери > 40 баллов означают уход в F):',
      '',
      '📊 **Общая сводка:**',
      '- Взвешенный GPA: **' + stats.effectiveGpa.toFixed(2) + '**' + simHeaderNote + ' (максимально возможный потолок GPA: **' + stats.ceilingGpa.toFixed(2) + '**) при сумме **' + fmt(stats.totalCredits) + ' кредитов**',
      '- Всего набрано баллов: **' + fmt(totalEarned) + '** из **' + fmt(totalMax) + '** возможных',
      '- Всего потеряно баллов: **-' + fmt(totalLost) + '**',
      '',
      '📚 **Детализация по предметам (отсортировано от наибольших потерь к наименьшим):**',
      subjectLines || 'Нет данных по предметам.',
      '',
      'Твой ответ всегда должен строиться по следующему чёткому шаблону:',
      '',
      '1. **Разбор ситуации и подводные камни:** Кратко оцени моё текущее положение своими словами. Выдели критические предметы (где потери близки к 40 или уже превысили 40) и скрытые риски (например, тяжёлые 3–6 кредитные курсы, где просадка сильнее всего бьёт по GPA, или предметы, где осталось мало неразыгранных баллов до 100).',
      '2. **Интуиция и стратегия распределения сил:** Объясни логику приоритизации через соотношение "кредиты × доступные баллы". Почему попытка "учить всё подряд одинаково" (подход в лоб) сейчас не сработает, и на каких 1–2 предметах фокус даст максимальный скачок итогового GPA.',
      '3. **Пошаговый план действий (с чего начать прямо сегодня):** Распиши конкретный план по шагам простым языком: за какой предмет браться первым, какие темы/долги закрыть в первую очередь и как правильно подойти к преподавателю или подготовке.',
      '4. **Оценка ресурсов и времени (Цена / Результат):** Оцени, сколько примерно усилий и времени потребует спасение каждого проблемного предмета и какой реальный итоговый GPA мы сможем зафиксировать.',
      '5. **Твой ход:** Спроси меня, с какого именно предмета из списка я готов начать разбор прямо сейчас, чтобы мы составили по нему детальный план подготовки или разобрали сложную тему.',
      '',
      'Тон: поддерживающий, структурный, без воды и нотаций, объясняй сложные учебные и тайм-менеджмент стратегии на простых жизненных аналогиях.'
    ].join('\n');
  }

  function copyTextToClipboard(text) {
    if (typeof GM_setClipboard === 'function') {
      GM_setClipboard(text, 'text');
      return Promise.resolve(true);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () {
        return true;
      });
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Promise.resolve(ok);
  }

  function injectStyles() {
    if (document.getElementById('ep-exact-styles')) return;
    const css = [
      '[data-ep-ui="1"] { font-family: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; box-sizing: border-box; }',
      '[data-ep-ui="1"] *, [data-ep-ui="1"] *::before, [data-ep-ui="1"] *::after { box-sizing: border-box; }',

      /* Укрупнённые плашки в таблице EduPage */
      '.ep-exact-badge { display: inline-flex; align-items: center; gap: 4px; margin-left: 8px; padding: 5px 12px; border-radius: 999px; font-size: 13px; font-weight: 700; line-height: 1.35; vertical-align: middle; white-space: nowrap; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08); }',
      '.ep-middle-cell-hidden { display: none !important; }',
      'table.ep-hide-middle-grades th:not(:first-child):not(:last-child) { display: none !important; }',
      'table.ep-hide-middle-grades th:last-child { width: auto !important; min-width: 220px; }',
      '.ep-single-cell-compact { font-size: 0 !important; }',
      '.ep-single-cell-compact > *:not([data-ep-ui="1"]) { display: none !important; }',

      /* Основная панель */
      '.ep-exact-panel { position: fixed; right: 20px; bottom: 20px; z-index: 99999; width: 660px; max-width: calc(100vw - 32px); max-height: 88vh; display: flex; flex-direction: column; background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 16px; box-shadow: 0 18px 45px rgba(15, 23, 42, 0.26); font-size: 15px; line-height: 1.45; overflow: hidden; }',
      '.ep-exact-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 18px; background: #ffffff; border-bottom: 1px solid #e2e8f0; }',
      '.ep-exact-title { font-size: 17px; font-weight: 800; color: #0f172a; letter-spacing: -0.01em; }',
      '.ep-exact-head-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; justify-content: flex-end; }',

      /* Кнопки шапки */
      '.ep-exact-action-btn { cursor: pointer; border: 1px solid #cbd5e1; border-radius: 9px; background: #f8fafc; color: #1e293b; font-size: 13px; font-weight: 700; padding: 7px 12px; transition: all 0.15s ease; }',
      '.ep-exact-action-btn:hover { background: #e2e8f0; border-color: #94a3b8; }',
      '.ep-exact-action-btn.active { background: #0f172a; color: #ffffff; border-color: #0f172a; }',
      '.ep-exact-snap-btn { cursor: pointer; border: 1px solid #bae6fd; border-radius: 9px; background: #f0f9ff; color: #0369a1; font-size: 13px; font-weight: 700; padding: 7px 12px; transition: all 0.15s ease; }',
      '.ep-exact-snap-btn:hover { background: #e0f2fe; }',
      '.ep-exact-snap-btn.has-diff { border-color: #34d399; background: #ecfdf5; color: #047857; }',
      '.ep-exact-reset-btn { cursor: pointer; border: 1px solid #c4b5fd; border-radius: 9px; background: #f5f3ff; color: #6d28d9; font-size: 13px; font-weight: 700; padding: 7px 12px; transition: all 0.15s ease; }',
      '.ep-exact-reset-btn:hover { background: #ede9fe; }',
      '.ep-exact-copy-btn { cursor: pointer; border: 1px solid #1d4ed8; border-radius: 9px; background: #2563eb; color: #ffffff; font-size: 13px; font-weight: 700; padding: 7px 14px; transition: all 0.15s ease; }',
      '.ep-exact-copy-btn:hover { background: #1d4ed8; }',
      '.ep-exact-copy-btn.copied { background: #16a34a; border-color: #15803d; }',
      '.ep-exact-close { cursor: pointer; border: 1px solid transparent; border-radius: 8px; background: #f1f5f9; font-size: 16px; font-weight: 700; padding: 5px 10px; color: #475569; margin-left: 2px; }',
      '.ep-exact-close:hover { background: #e2e8f0; color: #0f172a; }',

      /* Сводка GPA и потерь */
      '.ep-exact-summary { padding: 14px 18px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; }',
      '.ep-exact-stats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 10px; }',
      '.ep-exact-stat-card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04); }',
      '.ep-exact-stat-label { font-size: 13px; font-weight: 600; color: #475569; margin-bottom: 2px; }',
      '.ep-exact-stat-val { font-size: 24px; font-weight: 800; line-height: 1.2; }',
      '.ep-exact-stat-sub { font-size: 13px; font-weight: 600; color: #64748b; }',
      '.ep-exact-line { font-size: 13.5px; color: #334155; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }',

      /* Бейджи Diff-трекера и расчёта цели */
      '.ep-exact-diff-pill { display: inline-block; padding: 1px 7px; border-radius: 6px; font-size: 11.5px; font-weight: 800; margin-left: 6px; vertical-align: middle; }',
      '.ep-exact-diff-up { background: #dcfce7; color: #15803d; border: 1px solid #86efac; }',
      '.ep-exact-diff-down { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }',
      '.ep-exact-diff-new { background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd; }',
      '.ep-exact-target-line { margin-top: 4px; font-size: 12.5px; font-weight: 700; padding: 3px 8px; border-radius: 6px; display: inline-block; }',
      '.ep-exact-target-ok { background: #ede9fe; color: #5b21b6; }',
      '.ep-exact-target-hard { background: #fef3c7; color: #92400e; }',
      '.ep-exact-target-achieved { background: #dcfce7; color: #166534; }',
      '.ep-exact-target-impossible { background: #fee2e2; color: #991b1b; }',

      /* Список предметов в виде карточек */
      '.ep-exact-list { overflow-y: auto; padding: 12px 16px; background: #f1f5f9; display: flex; flex-direction: column; gap: 8px; }',
      '.ep-exact-item { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 11px 14px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04); transition: border-color 0.15s ease; }',
      '.ep-exact-item:hover { border-color: #cbd5e1; }',
      '.ep-exact-item.is-simulated { background: #faf5ff; border-color: #c4b5fd; }',
      '.ep-exact-item.has-diff-border { border-left: 4px solid #16a34a; }',
      '.ep-exact-subj-title { font-size: 14.5px; font-weight: 700; color: #0f172a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-bottom: 2px; }',
      '.ep-exact-subj-sub { font-size: 12.5px; color: #475569; }',

      /* Элементы управления внутри карточки предмета */
      '.ep-exact-controls { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }',
      '.ep-exact-grade-select { height: 32px; padding: 0 8px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc; color: #0f172a; font-size: 13px; font-weight: 700; cursor: pointer; outline: none; }',
      '.ep-exact-grade-select:hover { border-color: #94a3b8; background: #ffffff; }',
      '.ep-exact-grade-select.active-sim { border-color: #7c3aed; background: #ede9fe; color: #5b21b6; }',
      '.ep-exact-cr-wrap { height: 32px; display: inline-flex; align-items: center; gap: 4px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 8px; }',
      '.ep-exact-cr-wrap:focus-within { border-color: #2563eb; background: #ffffff; }',
      '.ep-exact-cr-input { width: 40px; border: 0; background: transparent; color: #0f172a; font-size: 13px; font-weight: 700; text-align: right; outline: none; }',
      '.ep-exact-cr-unit { font-size: 12.5px; color: #64748b; font-weight: 600; }',
      '.ep-exact-score-col { white-space: nowrap; text-align: right; min-width: 72px; }',
      '.ep-exact-lost-num { font-size: 15px; font-weight: 800; line-height: 1.25; }',
      '.ep-exact-raw-num { font-size: 12.5px; font-weight: 600; color: #64748b; }',

      /* Плавающая кнопка в свёрнутом виде */
      '.ep-exact-fab { position: fixed; right: 20px; bottom: 20px; z-index: 99998; cursor: pointer; border: 0; border-radius: 999px; padding: 13px 22px; background: #0f172a; color: #ffffff; font-size: 15px; font-weight: 700; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.32); transition: transform 0.15s ease; }',
      '.ep-exact-fab:hover { transform: translateY(-2px); }'
    ].join('\n');

    if (typeof GM_addStyle === 'function') {
      GM_addStyle(css);
    } else {
      const style = document.createElement('style');
      style.id = 'ep-exact-styles';
      style.textContent = css;
      document.head.appendChild(style);
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let panelEl = null;
  let fabEl = null;
  let minimized = false;

  function buildSimGradeOptionsHtml(subj) {
    const autoLabel = 'Авто (' + subj.currentGrade.letter + ')';
    let html = '<option value=""' + (!subj.simLetter ? ' selected' : '') + '>' + autoLabel + '</option>';
    for (let i = 0; i < GRADE_SCALE.length; i++) {
      const g = GRADE_SCALE[i];
      const sel = subj.simLetter === g.letter ? ' selected' : '';
      html += '<option value="' + g.letter + '"' + sel + '>' + g.letter + ' (' + g.gpa.toFixed(1) + ')</option>';
    }
    return html;
  }

  function decorateRow(subj) {
    let badge = subj.notesTd.querySelector('[data-ep-ui="1"].ep-exact-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.setAttribute('data-ep-ui', '1');
      badge.className = 'ep-exact-badge';
      subj.notesTd.appendChild(badge);
    }

    const style = getLossStyle(subj.lost);
    badge.style.backgroundColor = style.bg;
    badge.style.color = style.text;
    badge.style.border = '1px solid ' + style.border;

    const crTag = ' [' + fmt(subj.credits) + ' кр.]';
    const hiddenWarn = subj.hasHidden ? ' ⚠️ есть скрытые' : '';
    const simTag = subj.simGrade ? ' • Цель: ' + subj.simGrade.letter : '';
    let diffTag = '';
    if (subj.isNewSubject) {
      diffTag = ' 🆕';
    } else if (Math.abs(subj.diffEarned) > 0.005) {
      diffTag = subj.diffEarned > 0 ? ' 🆕 +' + fmt(subj.diffEarned) : ' ⚠️ ' + fmt(subj.diffEarned);
    }

    const capInfo = subj.isCappedAt100
      ? ' (порог 100 зафиксирован, сумма всех заданий: ' + fmt(subj.rawEarned) + '/' + fmt(subj.rawMax) + ')'
      : '';

    if (subj.lost > 0.005) {
      const warnPrefix = style.isBlack ? '☠️ ' : '';
      badge.textContent = warnPrefix + '−' + fmt(subj.lost) + ' (' + fmt(subj.earned) + '/' + fmt(subj.max) + ') • ' + subj.currentGrade.letter + simTag + crTag + diffTag + hiddenWarn;
      badge.title = 'Вес: ' + fmt(subj.credits) + ' кр. | Набрано ' + fmt(subj.earned) + ' из ' + fmt(subj.max) + capInfo + ' (' + fmt(subj.currentPct, 1) + '%, оценка: ' + subj.currentGrade.letter + '). Потеряно: ' + fmt(subj.lost) + ' б.' + (style.isBlack ? ' (КРИТИЧЕСКИЙ ПОРОГ >40!)' : '') + ' Макс. итог: ' + fmt(subj.maxPossibleFinal) + '/100 (' + subj.ceilingGrade.letter + ').';
    } else {
      badge.textContent = '0 потерь (' + fmt(subj.earned) + '/' + fmt(subj.max) + ') • ' + subj.currentGrade.letter + simTag + crTag + diffTag + hiddenWarn;
      badge.title = 'Вес: ' + fmt(subj.credits) + ' кр. | Набрано максимум ' + fmt(subj.earned) + ' из ' + fmt(subj.max) + capInfo + '. До порога 100 осталось разыграть: ' + fmt(subj.remainingTo100) + '.';
    }
  }

  function renderPanel(subjects) {
    latestSubjects = subjects;

    if (!panelEl) {
      panelEl = document.createElement('div');
      panelEl.className = 'ep-exact-panel';
      panelEl.setAttribute('data-ep-ui', '1');
      document.body.appendChild(panelEl);
    }
    if (!fabEl) {
      fabEl = document.createElement('button');
      fabEl.className = 'ep-exact-fab';
      fabEl.setAttribute('data-ep-ui', '1');
      fabEl.addEventListener('click', function () {
        minimized = false;
        renderPanel(latestSubjects);
      });
      document.body.appendChild(fabEl);
    }

    let totalEarned = 0;
    let totalMax = 0;
    let totalLost = 0;
    let anyHidden = false;
    for (let i = 0; i < subjects.length; i++) {
      totalEarned += subjects[i].earned;
      totalMax += subjects[i].max;
      totalLost += subjects[i].lost;
      if (subjects[i].hasHidden) anyHidden = true;
    }

    const stats = calculateGpaStats(subjects);
    const simBadgeText = stats.simCount > 0 ? ' [Цель]' : '';
    const diffFabText = stats.changedSubjectsCount > 0 ? ' • 🆕 ' + stats.changedSubjectsCount : '';

    fabEl.textContent = '📊 GPA: ' + stats.effectiveGpa.toFixed(2) + simBadgeText + ' (' + fmt(stats.totalCredits) + ' кр.) | Потери: −' + fmt(totalLost) + diffFabText;

    if (minimized) {
      panelEl.style.display = 'none';
      fabEl.style.display = 'inline-block';
      return;
    }

    panelEl.style.display = 'flex';
    fabEl.style.display = 'none';

    const indexedSubjects = subjects.map(function (s, idx) {
      return { subj: s, origIdx: idx };
    });

    if (sortByLostDesc) {
      indexedSubjects.sort(function (a, b) {
        if (Math.abs(b.subj.lost - a.subj.lost) > 0.005) {
          return b.subj.lost - a.subj.lost;
        }
        return b.subj.credits - a.subj.credits;
      });
    }

    let rowsHtml = '<div style="color:#64748b;padding:14px;text-align:center;font-size:14px;">Предметы с оценками на этой странице не найдены.</div>';
    if (indexedSubjects.length) {
      rowsHtml = indexedSubjects.map(function (entry) {
        const x = entry.subj;
        const idx = entry.origIdx;
        const st = getLossStyle(x.lost);
        const pillHtml = st.isBlack
          ? '<span style="display:inline-block;background:#000;color:#fff;padding:2px 8px;border-radius:7px;font-weight:800;font-size:14px;">−' + fmt(x.lost) + '</span>'
          : '<div class="ep-exact-lost-num" style="color:' + st.inlineText + ';">−' + fmt(x.lost) + '</div>';

        const hiddenTag = x.hasHidden ? ' <span style="color:#d97706;font-weight:700;">(раскрывается…)</span>' : '';
        const rawHint = x.isCappedAt100
          ? ' title="Сумма всех заданий: ' + fmt(x.rawEarned) + ' / ' + fmt(x.rawMax) + ' (потолок 100)"'
          : '';

        // Бейдж изменений с последнего снимка
        let diffHtml = '';
        let hasDiff = false;
        if (x.isNewSubject) {
          hasDiff = true;
          diffHtml = '<span class="ep-exact-diff-pill ep-exact-diff-new">🆕 новый</span>';
        } else if (Math.abs(x.diffEarned) > 0.005) {
          hasDiff = true;
          const up = x.diffEarned > 0;
          diffHtml = '<span class="ep-exact-diff-pill ' + (up ? 'ep-exact-diff-up' : 'ep-exact-diff-down') + '">' +
            (up ? '🆕 +' : '⚠️ ') + fmt(x.diffEarned) + ' б.</span>';
        } else if (Math.abs(x.diffMax) > 0.005) {
          hasDiff = true;
          diffHtml = '<span class="ep-exact-diff-pill ep-exact-diff-new">макс ' + (x.diffMax > 0 ? '+' : '') + fmt(x.diffMax) + '</span>';
        }

        // Расчёт требуемых баллов из остатка до 100 для выбранной буквы
        let targetHtml = '';
        if (x.simGrade) {
          const req = calcTargetRequirement(x, x.simGrade);
          if (req) {
            targetHtml = '<div><span class="ep-exact-target-line ep-exact-target-' + req.status + '">' + req.text + '</span></div>';
          }
        }

        const itemClasses = ['ep-exact-item'];
        if (x.simGrade) itemClasses.push('is-simulated');
        if (hasDiff) itemClasses.push('has-diff-border');

        const selectCls = x.simGrade ? 'ep-exact-grade-select active-sim' : 'ep-exact-grade-select';
        const gradeDisplay = x.simGrade
          ? 'Реал: <b>' + x.currentGrade.letter + '</b> (' + fmt(x.currentPct, 1) + '%) → Цель: <b style="color:#6d28d9;">' + x.simGrade.letter + '</b>'
          : 'Тек: <b>' + x.currentGrade.letter + '</b> (' + fmt(x.currentPct, 1) + '%)';

        return (
          '<div class="' + itemClasses.join(' ') + '">' +
            '<div style="min-width:0;flex:1;">' +
              '<div class="ep-exact-subj-title" title="' + escapeHtml(x.title) + '">' + escapeHtml(x.title) + diffHtml + hiddenTag + '</div>' +
              '<div class="ep-exact-subj-sub">' + gradeDisplay + ' • Потолок: <b>' + x.ceilingGrade.letter + '</b> (' + fmt(x.maxPossibleFinal) + '/100)</div>' +
              targetHtml +
            '</div>' +
            '<div class="ep-exact-controls">' +
              '<select class="' + selectCls + '" data-sim-idx="' + idx + '" title="Выбрать целевую букву: посчитает GPA и сколько баллов нужно набрать из остатка">' +
                buildSimGradeOptionsHtml(x) +
              '</select>' +
              '<label class="ep-exact-cr-wrap" title="Введите количество кредитов предмета">' +
                '<input type="number" step="0.5" min="0" max="30" class="ep-exact-cr-input" data-subj-idx="' + idx + '" value="' + fmt(x.credits) + '" />' +
                '<span class="ep-exact-cr-unit">кр.</span>' +
              '</label>' +
              '<div class="ep-exact-score-col"' + rawHint + '>' +
                pillHtml +
                '<div class="ep-exact-raw-num">' + fmt(x.earned) + ' / ' + fmt(x.max) + (x.isCappedAt100 ? '*' : '') + '</div>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }

    const toggleGradesLabel = hideMiddleGrades ? '👁️ Показать оценки' : '🙈 Скрыть оценки';
    const toggleGradesCls = hideMiddleGrades ? 'ep-exact-action-btn active' : 'ep-exact-action-btn';

    const sortLabel = sortByLostDesc ? '⬇️ По потерям' : '🔤 По порядку';
    const sortCls = sortByLostDesc ? 'ep-exact-action-btn active' : 'ep-exact-action-btn';

    const snap = loadSnapshot();
    const snapDateStr = snap && snap.savedAt ? formatSnapDate(snap.savedAt) : '';
    const snapBtnCls = stats.changedSubjectsCount > 0 ? 'ep-exact-snap-btn has-diff' : 'ep-exact-snap-btn';
    const snapBtnLabel = stats.changedSubjectsCount > 0
      ? '📌 Зафиксировать (+' + stats.changedSubjectsCount + ')'
      : '📌 Снимок' + (snapDateStr ? ' (' + snapDateStr + ')' : '');

    const resetSimBtnHtml = stats.simCount > 0
      ? '<button class="ep-exact-reset-btn" id="ep-reset-sim-btn" title="Вернуть все предметы к реальным текущим оценкам">↺ Сброс (' + stats.simCount + ')</button>'
      : '';

    let gpaSubNote = 'Потолок: <b>' + stats.ceilingGpa.toFixed(2) + '</b>';
    if (stats.simCount > 0) {
      gpaSubNote = 'Реал: <b>' + stats.realGpa.toFixed(2) + '</b> • Потолок: <b>' + stats.ceilingGpa.toFixed(2) + '</b>';
    } else if (stats.prevRealGpa !== null && Math.abs(stats.realGpa - stats.prevRealGpa) >= 0.005) {
      const gpaDelta = stats.realGpa - stats.prevRealGpa;
      const deltaColor = gpaDelta > 0 ? '#15803d' : '#b91c1c';
      gpaSubNote = 'было <b>' + stats.prevRealGpa.toFixed(2) + '</b> (<b style="color:' + deltaColor + ';">' + (gpaDelta > 0 ? '+' : '') + gpaDelta.toFixed(2) + '</b>)';
    }

    const gpaColor = stats.simCount > 0 ? '#6d28d9' : '#1d4ed8';

    panelEl.innerHTML =
      '<div class="ep-exact-head">' +
        '<span class="ep-exact-title">Взвешенный GPA и потери</span>' +
        '<div class="ep-exact-head-actions">' +
          resetSimBtnHtml +
          '<button class="' + snapBtnCls + '" id="ep-snap-btn" title="Сохранить текущие баллы как точку отсчёта для отслеживания новых оценок">' + snapBtnLabel + '</button>' +
          '<button class="' + sortCls + '" id="ep-sort-btn" title="Переключить сортировку: по убыванию потерь или по порядку в таблице">' + sortLabel + '</button>' +
          '<button class="' + toggleGradesCls + '" id="ep-toggle-grades-btn" title="Скрыть или показать промежуточные столбцы с оценками в таблице">' + toggleGradesLabel + '</button>' +
          '<button class="ep-exact-copy-btn" id="ep-copy-report-btn" title="Скопировать отчёт с промптом для AI-ментора">📋 Отчёт</button>' +
          '<button class="ep-exact-close" title="Свернуть">✕</button>' +
        '</div>' +
      '</div>' +
      '<div class="ep-exact-summary">' +
        '<div class="ep-exact-stats-grid">' +
          '<div class="ep-exact-stat-card">' +
            '<div class="ep-exact-stat-label">' + (stats.simCount > 0 ? 'Предполагаемый GPA (цель)' : 'Взвешенный GPA') + '</div>' +
            '<div class="ep-exact-stat-val" style="color:' + gpaColor + ';">' + stats.effectiveGpa.toFixed(2) + ' <span class="ep-exact-stat-sub">(' + gpaSubNote + ')</span></div>' +
          '</div>' +
          '<div class="ep-exact-stat-card">' +
            '<div class="ep-exact-stat-label">Всего потеряно баллов</div>' +
            '<div class="ep-exact-stat-val" style="color:#b91c1c;">−' + fmt(totalLost) + ' б.</div>' +
          '</div>' +
        '</div>' +
        '<div class="ep-exact-line">' +
          '<span>Кредитов: <b>' + fmt(stats.totalCredits) + '</b> • Получено: <b>' + fmt(totalEarned) + ' / ' + fmt(totalMax) + '</b></span>' +
          (stats.changedSubjectsCount > 0 ? '<span>• <b style="color:#15803d;">🆕 Изменений с прошлого снимка: ' + stats.changedSubjectsCount + '</b></span>' : '') +
          (anyHidden ? '<span>• <b style="color:#d97706;">Раскрываю скрытые оценки…</b></span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="ep-exact-list">' + rowsHtml + '</div>';

    const resetSimBtn = panelEl.querySelector('#ep-reset-sim-btn');
    if (resetSimBtn) {
      resetSimBtn.addEventListener('click', function () {
        clearAllSimGrades();
        lastDataSignature = '';
        run(true);
      });
    }

    const snapBtn = panelEl.querySelector('#ep-snap-btn');
    if (snapBtn) {
      snapBtn.addEventListener('click', function () {
        saveSnapshotFromSubjects(latestSubjects);
        snapBtn.textContent = '✅ Зафиксировано!';
        setTimeout(function () {
          lastDataSignature = '';
          run(true);
        }, 900);
      });
    }

    const sortBtn = panelEl.querySelector('#ep-sort-btn');
    if (sortBtn) {
      sortBtn.addEventListener('click', function () {
        sortByLostDesc = !sortByLostDesc;
        saveBoolState(CONFIG.sortByLostKey, sortByLostDesc);
        lastDataSignature = '';
        run(true);
      });
    }

    const toggleGradesBtn = panelEl.querySelector('#ep-toggle-grades-btn');
    if (toggleGradesBtn) {
      toggleGradesBtn.addEventListener('click', function () {
        hideMiddleGrades = !hideMiddleGrades;
        saveBoolState(CONFIG.hideGradesKey, hideMiddleGrades);
        lastDataSignature = '';
        run(true);
      });
    }

    const simSelects = panelEl.querySelectorAll('.ep-exact-grade-select');
    for (let i = 0; i < simSelects.length; i++) {
      simSelects[i].addEventListener('change', function (e) {
        const idx = parseInt(e.target.getAttribute('data-sim-idx'), 10);
        const val = e.target.value;
        if (latestSubjects[idx]) {
          setSubjectSimGrade(latestSubjects[idx].title, val);
          lastDataSignature = '';
          run(true);
        }
      });
    }

    const inputs = panelEl.querySelectorAll('.ep-exact-cr-input');
    for (let i = 0; i < inputs.length; i++) {
      inputs[i].addEventListener('change', function (e) {
        const idx = parseInt(e.target.getAttribute('data-subj-idx'), 10);
        const rawVal = String(e.target.value).replace(',', '.');
        const newCr = parseFloat(rawVal);
        if (latestSubjects[idx] && Number.isFinite(newCr) && newCr >= 0) {
          latestSubjects[idx].credits = newCr;
          setSubjectCredits(latestSubjects[idx].title, newCr);
          lastDataSignature = '';
          run(true);
        }
      });
    }

    const copyBtn = panelEl.querySelector('#ep-copy-report-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        const promptText = buildStudentMentorPrompt(latestSubjects);
        copyTextToClipboard(promptText).then(function () {
          copyBtn.textContent = '✅ Готово!';
          copyBtn.classList.add('copied');
          setTimeout(function () {
            copyBtn.textContent = '📋 Отчёт';
            copyBtn.classList.remove('copied');
          }, 2200);
        }).catch(function (err) {
          console.error('[edupage-exact] Ошибка копирования:', err);
          copyBtn.textContent = '❌ Ошибка';
        });
      });
    }

    panelEl.querySelector('.ep-exact-close').addEventListener('click', function () {
      minimized = true;
      renderPanel(latestSubjects);
    });
  }

  function run(force) {
    if (isUpdating) return;
    isUpdating = true;

    try {
      const subjects = parseSubjectRows();
      const sig = makeSignature(subjects);

      if (!force && sig === lastDataSignature && panelEl) {
        return;
      }
      lastDataSignature = sig;

      for (let i = 0; i < subjects.length; i++) {
        decorateRow(subjects[i]);
      }

      applyMiddleGradesVisibility(subjects);

      log('Обновлено предметов:', subjects.length);
      renderPanel(subjects);

      if (CONFIG.autoExpandHiddenGrades && !isExpanding) {
        const hasHidden = subjects.some(function (s) {
          return s.hasHidden;
        });
        if (hasHidden) {
          expandHiddenGrades();
        }
      }
    } finally {
      isUpdating = false;
    }
  }

  function isOwnMutation(m) {
    const target = m.target && m.target.nodeType === 1 ? m.target : m.target && m.target.parentElement;
    if (target && target.closest && target.closest('[data-ep-ui="1"]')) return true;

    const nodes = [].concat(Array.from(m.addedNodes || []), Array.from(m.removedNodes || []));
    if (nodes.length > 0) {
      const allOurs = nodes.every(function (n) {
        return n.nodeType === 1 && n.getAttribute && n.getAttribute('data-ep-ui') === '1';
      });
      if (allOurs) return true;
    }
    return false;
  }

  function init() {
    injectStyles();
    run(true);

    let timer = null;
    const observer = new MutationObserver(function (mutations) {
      if (isUpdating) return;
      let hasExternalChange = false;
      for (let i = 0; i < mutations.length; i++) {
        if (!isOwnMutation(mutations[i])) {
          hasExternalChange = true;
          break;
        }
      }
      if (!hasExternalChange) return;

      clearTimeout(timer);
      timer = setTimeout(function () {
        run(false);
      }, CONFIG.debounceMs);
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  init();
})();
