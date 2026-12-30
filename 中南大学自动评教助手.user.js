// ==UserScript==
// @name         中南大学自动评教助手
// @namespace    https://csu.edu.cn/csu-auto-evaluate
// @version      1.2.0
// @description  中南大学强智教务系统（csujwc）自动评教助手：进入列表页自动逐门评教并保存（避开全选同一项），已有评教数据时不自动重跑，提供“手动全部提交”按钮逐门正式提交。
// @author       Antigravity
// @match        http://csujwc.its.csu.edu.cn/jsxsd/xspj/*
// @match        https://csujwc.its.csu.edu.cn/jsxsd/xspj/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @run-at       document-end
// ==/UserScript==

(function () {
    'use strict';

    const STORAGE_KEY_MODE = 'csu_eval_mode';
    const STORAGE_KEY_COMMENT = 'csu_eval_default_comment';
    const SESSION_KEY_RAN_PREFIX = 'csu_eval_auto_ran_';

    const MODES = {
        high: {
            label: '极高分',
            desc: '全部选第1项（最优），随机1题选第2项（次优）',
        },
        medium: {
            label: '中等',
            desc: '在第2项与第3项间随机，确保不全选同一项',
        },
        random: {
            label: '随机',
            desc: '在前3项（优/良/中）间随机，确保不全选同一项',
        },
    };

    const DEFAULT_COMMENT = '老师授课认真负责，讲解清晰透彻，收获很大！';

    // ==================== 通用工具 ====================
    function getPref(key, defaultVal) {
        try {
            if (typeof GM_getValue === 'function') {
                return GM_getValue(key, defaultVal);
            }
        } catch (_) {}
        try {
            const raw = localStorage.getItem(key);
            return raw === null ? defaultVal : JSON.parse(raw);
        } catch (_) {
            return defaultVal;
        }
    }

    function setPref(key, val) {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, val);
                return;
            }
        } catch (_) {}
        try {
            localStorage.setItem(key, JSON.stringify(val));
        } catch (_) {}
    }

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function getVisibleText(cell) {
        if (!cell) return '';
        const clone = cell.cloneNode(true);
        clone.querySelectorAll('font[style*="hidden"], [style*="display: none"], [style*="display:none"]').forEach((n) => n.remove());
        return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function injectStyles() {
        if (document.getElementById('csu-eval-helper-style')) return;
        const style = document.createElement('style');
        style.id = 'csu-eval-helper-style';
        style.textContent = `
            #csu-eval-panel {
                position: fixed;
                right: 18px;
                bottom: 18px;
                z-index: 999999;
                width: 286px;
                background: #ffffff;
                border: 1px solid #d9e2ec;
                border-radius: 10px;
                box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16);
                font-family: -apple-system, BlinkMacSystemFont, "Microsoft YaHei", sans-serif;
                font-size: 13px;
                color: #1f2937;
                overflow: hidden;
                user-select: none;
            }
            #csu-eval-panel .ceh-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 9px 12px;
                background: linear-gradient(135deg, #1d4ed8, #2563eb);
                color: #fff;
                font-weight: 600;
                font-size: 13px;
                cursor: pointer;
            }
            #csu-eval-panel .ceh-toggle {
                font-size: 12px;
                opacity: 0.9;
            }
            #csu-eval-panel .ceh-body {
                padding: 12px;
                display: flex;
                flex-direction: column;
                gap: 10px;
            }
            #csu-eval-panel.collapsed .ceh-body {
                display: none;
            }
            #csu-eval-panel .ceh-row {
                display: flex;
                flex-direction: column;
                gap: 5px;
            }
            #csu-eval-panel .ceh-label {
                font-size: 12px;
                color: #4b5563;
                font-weight: 600;
            }
            #csu-eval-panel .ceh-mode-group {
                display: grid;
                grid-template-columns: 1fr 1fr 1fr;
                gap: 6px;
            }
            #csu-eval-panel .ceh-mode-btn {
                padding: 6px 4px;
                border: 1px solid #cbd5e1;
                border-radius: 6px;
                background: #f8fafc;
                color: #334155;
                font-size: 12px;
                cursor: pointer;
                transition: all 0.15s ease;
                text-align: center;
            }
            #csu-eval-panel .ceh-mode-btn:hover {
                border-color: #2563eb;
                color: #2563eb;
            }
            #csu-eval-panel .ceh-mode-btn.active {
                background: #2563eb;
                border-color: #2563eb;
                color: #ffffff;
                font-weight: 600;
            }
            #csu-eval-panel .ceh-desc {
                font-size: 11px;
                color: #64748b;
                line-height: 1.4;
            }
            #csu-eval-panel .ceh-actions {
                display: flex;
                flex-direction: column;
                gap: 7px;
            }
            #csu-eval-panel .ceh-actions-row {
                display: flex;
                gap: 7px;
            }
            #csu-eval-panel .ceh-btn {
                flex: 1;
                padding: 8px 10px;
                border: none;
                border-radius: 6px;
                font-size: 12px;
                font-weight: 600;
                cursor: pointer;
                transition: opacity 0.15s ease;
            }
            #csu-eval-panel .ceh-btn:hover:not(:disabled) {
                opacity: 0.9;
            }
            #csu-eval-panel .ceh-btn:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }
            #csu-eval-panel .ceh-btn-primary {
                background: #2563eb;
                color: #ffffff;
            }
            #csu-eval-panel .ceh-btn-secondary {
                background: #eef2ff;
                color: #1d4ed8;
                border: 1px solid #c7d2fe;
            }
            #csu-eval-panel .ceh-btn-danger {
                background: #dc2626;
                color: #ffffff;
            }
            #csu-eval-panel .ceh-status {
                padding: 8px 10px;
                border-radius: 6px;
                background: #f0f9ff;
                border: 1px solid #bae6fd;
                color: #0369a1;
                font-size: 12px;
                line-height: 1.5;
                word-break: break-all;
            }
            #csu-eval-panel .ceh-status.success {
                background: #f0fdf4;
                border-color: #bbf7d0;
                color: #15803d;
            }
            #csu-eval-panel .ceh-status.warn {
                background: #fffbeb;
                border-color: #fde68a;
                color: #b45309;
            }
            #csu-eval-panel .ceh-progress-wrap {
                width: 100%;
                height: 6px;
                background: #e2e8f0;
                border-radius: 999px;
                overflow: hidden;
                display: none;
            }
            #csu-eval-panel .ceh-progress-bar {
                height: 100%;
                width: 0%;
                background: linear-gradient(90deg, #2563eb, #3b82f6);
                transition: width 0.2s ease;
            }
            #csu-eval-panel .ceh-tip {
                font-size: 11px;
                color: #6b7280;
                border-top: 1px solid #f1f5f9;
                padding-top: 8px;
                line-height: 1.45;
            }
            .ceh-highlight-row {
                background-color: #fef9c3 !important;
                transition: background-color 0.25s ease;
            }
        `;
        document.head.appendChild(style);
    }

    // ==================== 核心打分算法 ====================
    function getQuestionGroups(doc) {
        const xhInputs = Array.from(doc.getElementsByName('pj06xh'));
        const groups = [];
        for (const xhInput of xhInputs) {
            const xh = xhInput.value;
            const radios = Array.from(doc.getElementsByName(`pj0601id_${xh}`)).filter(
                (el) => el.type === 'radio' && !el.disabled
            );
            if (radios.length > 0) {
                const tr = xhInput.closest('tr');
                groups.push({ xh, radios, tr });
            }
        }
        return groups;
    }

    function pickChoiceIndexes(groups, mode) {
        const count = groups.length;
        if (count === 0) return [];

        const picks = [];
        if (mode === 'high') {
            const downgradeIdx = count > 1 ? Math.floor(Math.random() * count) : -1;
            for (let i = 0; i < count; i++) {
                const maxIdx = groups[i].radios.length - 1;
                picks.push(i === downgradeIdx && maxIdx >= 1 ? 1 : 0);
            }
        } else if (mode === 'medium') {
            for (let i = 0; i < count; i++) {
                const maxIdx = groups[i].radios.length - 1;
                const candidates = [1, 2].filter((idx) => idx <= maxIdx);
                picks.push(candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : 0);
            }
        } else {
            for (let i = 0; i < count; i++) {
                const upper = Math.min(3, groups[i].radios.length);
                picks.push(Math.floor(Math.random() * upper));
            }
        }

        // 兜底：确保不全选同一列，100% 避开“请不要选相同一项！”
        if (count > 1 && picks.every((p) => p === picks[0])) {
            const targetIdx = Math.floor(Math.random() * count);
            const maxIdx = groups[targetIdx].radios.length - 1;
            if (maxIdx >= 1) {
                picks[targetIdx] = picks[targetIdx] === 0 ? 1 : 0;
            }
        }

        return picks;
    }

    function ensureCommentFilled(doc, dispatchEvents = false) {
        const jynrs = Array.from(doc.getElementsByName('jynr'));
        const comment = getPref(STORAGE_KEY_COMMENT, DEFAULT_COMMENT);
        for (const el of jynrs) {
            if (!el.value || !el.value.trim()) {
                el.value = comment;
                if (dispatchEvents) {
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
        }
    }

    function isAllSameColumn(groups) {
        if (groups.length <= 1) return false;
        const checkedIndexes = groups.map((g) => g.radios.findIndex((r) => r.checked));
        if (checkedIndexes.some((idx) => idx < 0)) return false;
        return checkedIndexes.every((idx) => idx === checkedIndexes[0]);
    }

    function fillDocumentForm(doc, mode, highlightInDom = false) {
        const groups = getQuestionGroups(doc);
        if (groups.length === 0) {
            return { ok: false, skipped: false, message: '未检测到可填写的评教指标' };
        }

        if (highlightInDom) {
            groups.forEach((g) => g.tr && g.tr.classList.remove('ceh-highlight-row'));
        }

        const picks = pickChoiceIndexes(groups, mode);
        let downgradedInfo = '';

        groups.forEach((g, idx) => {
            const radioIdx = picks[idx];
            g.radios.forEach((r, rIdx) => {
                r.checked = rIdx === radioIdx;
                if (rIdx === radioIdx) {
                    r.setAttribute('checked', 'checked');
                    if (highlightInDom) {
                        r.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                } else {
                    r.removeAttribute('checked');
                }
            });
            if (highlightInDom && mode === 'high' && radioIdx === 1 && g.tr) {
                g.tr.classList.add('ceh-highlight-row');
                downgradedInfo = `第 ${idx + 1} 题（次优）`;
            }
        });

        ensureCommentFilled(doc, highlightInDom);

        return {
            ok: true,
            count: groups.length,
            downgradedInfo,
            message: `已填充 ${groups.length} 项${downgradedInfo ? `（降档：${downgradedInfo}）` : ''}`,
        };
    }

    function serializeFormToParams(form) {
        const params = new URLSearchParams();
        const elements = Array.from(form.elements || form.querySelectorAll('input, textarea, select'));
        for (const el of elements) {
            if (!el.name || el.disabled) continue;
            const tag = el.tagName.toLowerCase();
            const type = (el.type || '').toLowerCase();
            if (type === 'button' || type === 'submit' || type === 'reset' || type === 'file') {
                continue;
            }
            if (type === 'radio' || type === 'checkbox') {
                if (!el.checked) continue;
            }
            if (tag === 'select' && el.multiple) {
                Array.from(el.options).forEach((opt) => {
                    if (opt.selected) params.append(el.name, opt.value);
                });
            } else {
                params.append(el.name, el.value ?? '');
            }
        }
        return params;
    }

    // ==================== 评教表单页逻辑 (xspj_edit.do) ====================
    function triggerPageSaveOnly() {
        const bcBtn = document.getElementById('bc');
        const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        if (bcBtn && !bcBtn.disabled) {
            if (typeof pageWin.saveData === 'function') {
                pageWin.saveData(bcBtn, '0');
                return true;
            }
            bcBtn.click();
            return true;
        }
        return false;
    }

    function initEditPage() {
        injectStyles();

        let currentMode = getPref(STORAGE_KEY_MODE, 'high');
        if (!MODES[currentMode]) currentMode = 'high';

        const panel = document.createElement('div');
        panel.id = 'csu-eval-panel';
        panel.innerHTML = `
            <div class="ceh-header" title="点击展开/收起">
                <span>中南大学评教助手</span>
                <span class="ceh-toggle">收起</span>
            </div>
            <div class="ceh-body">
                <div class="ceh-row">
                    <div class="ceh-label">打分策略</div>
                    <div class="ceh-mode-group">
                        <button type="button" class="ceh-mode-btn" data-mode="high">极高分</button>
                        <button type="button" class="ceh-mode-btn" data-mode="medium">中等</button>
                        <button type="button" class="ceh-mode-btn" data-mode="random">随机</button>
                    </div>
                    <div class="ceh-desc" id="ceh-mode-desc"></div>
                </div>
                <div class="ceh-actions-row">
                    <button type="button" class="ceh-btn ceh-btn-secondary" id="ceh-btn-refill">重新随机填充</button>
                    <button type="button" class="ceh-btn ceh-btn-primary" id="ceh-btn-save">填充并保存</button>
                </div>
                <div class="ceh-status" id="ceh-status">检测中…</div>
                <div class="ceh-tip">仅执行「保存」（不会自动提交）。黄色高亮行表示降档项，确认无误后可点页面底部「提 交」或回列表页统一提交。</div>
            </div>
        `;
        document.body.appendChild(panel);

        const header = panel.querySelector('.ceh-header');
        const toggleText = panel.querySelector('.ceh-toggle');
        const modeBtns = Array.from(panel.querySelectorAll('.ceh-mode-btn'));
        const modeDesc = panel.querySelector('#ceh-mode-desc');
        const btnRefill = panel.querySelector('#ceh-btn-refill');
        const btnSave = panel.querySelector('#ceh-btn-save');
        const statusBox = panel.querySelector('#ceh-status');

        header.addEventListener('click', () => {
            panel.classList.toggle('collapsed');
            toggleText.textContent = panel.classList.contains('collapsed') ? '展开' : '收起';
        });

        function setStatus(text, type = '') {
            statusBox.textContent = text;
            statusBox.className = `ceh-status${type ? ` ${type}` : ''}`;
        }

        function renderMode() {
            modeBtns.forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.mode === currentMode);
            });
            modeDesc.textContent = MODES[currentMode].desc;
        }

        modeBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                currentMode = btn.dataset.mode;
                setPref(STORAGE_KEY_MODE, currentMode);
                renderMode();
                const res = fillDocumentForm(document, currentMode, true);
                setStatus(res.message, res.ok ? 'success' : 'warn');
            });
        });

        btnRefill.addEventListener('click', () => {
            const res = fillDocumentForm(document, currentMode, true);
            setStatus(res.message, res.ok ? 'success' : 'warn');
        });

        btnSave.addEventListener('click', () => {
            const res = fillDocumentForm(document, currentMode, true);
            if (!res.ok) {
                setStatus(res.message, 'warn');
                return;
            }
            const saved = triggerPageSaveOnly();
            setStatus(saved ? `${res.message} · 已触发保存` : `${res.message} · 未找到保存按钮`, saved ? 'success' : 'warn');
        });

        renderMode();

        // 检测是否已有评教数据
        const groups = getQuestionGroups(document);
        if (groups.length === 0) {
            setStatus('当前页面无待填写项（可能已提交或处于查看模式）', 'warn');
            return;
        }

        const hasChecked = groups.some((g) => g.radios.some((r) => r.checked));
        if (hasChecked) {
            setStatus('检测到已有评教数据，未自动覆盖。如需修改可点击上方按钮。', 'warn');
            return;
        }

        // 无已有评教数据时，自动填充并保存
        const res = fillDocumentForm(document, currentMode, true);
        if (res.ok) {
            const saved = triggerPageSaveOnly();
            setStatus(
                saved ? `${res.message} · 已自动保存（未提交）` : `${res.message} · 请手动点击保存`,
                saved ? 'success' : 'warn'
            );
        } else {
            setStatus(res.message, 'warn');
        }
    }

    // ==================== 评教课程列表页逻辑 (xspj_list.do) ====================
    function parseListItems() {
        const rows = Array.from(document.querySelectorAll('#dataList tr'));
        const items = [];

        for (const tr of rows) {
            const editLink = Array.from(tr.querySelectorAll('a')).find((a) => {
                const href = a.getAttribute('href') || '';
                return href.includes('xspj_edit.do');
            });
            if (!editLink) continue;

            const href = editLink.getAttribute('href') || '';
            const match = href.match(/['"]([^'"]*xspj_edit\.do[^'"]*)['"]/);
            if (!match || !match[1]) continue;

            const url = match[1];
            const teacher = tr.querySelector('td.standard')?.textContent?.trim() || '未知教师';
            const scoreText = getVisibleText(tr.cells[5]);
            const submitText = getVisibleText(tr.cells[6]);
            const zpfMatch = url.match(/[?&]zpf=([^&]+)/);
            const zpfVal = zpfMatch ? parseFloat(zpfMatch[1]) : 0;
            const scoreVal = parseFloat(scoreText) || 0;

            const isSubmitted = submitText.includes('是');
            const hasSavedData = isSubmitted || scoreVal > 0 || zpfVal > 0;

            items.push({
                url,
                teacher,
                scoreVal,
                isSubmitted,
                hasSavedData,
                tr,
            });
        }

        return items;
    }

    /**
     * 对单门课程执行保存（issubmit='0'）或正式提交（issubmit='1'）
     * - 保存模式（isSubmit=false）：若表单已有勾选数据，直接跳过不覆盖
     * - 提交模式（isSubmit=true）：若表单已有完整勾选且合规，保留原选项直接提交；否则按策略补填后提交
     */
    async function processSingleCourse(item, mode, isSubmit) {
        const resp = await fetch(item.url, { credentials: 'same-origin' });
        if (!resp.ok) {
            throw new Error(`拉取表单失败 (HTTP ${resp.status})`);
        }
        const html = await resp.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const form = doc.getElementById('Form1') || doc.querySelector('form[name="Form1"]');
        if (!form) {
            throw new Error('未找到评教表单 Form1');
        }

        const groups = getQuestionGroups(doc);
        if (groups.length === 0) {
            return { status: 'skipped', reason: '无待评指标或已提交' };
        }

        const hasAnyChecked = groups.some((g) => g.radios.some((r) => r.checked));
        const isAllChecked = groups.every((g) => g.radios.some((r) => r.checked));

        if (!isSubmit) {
            // 仅保存模式：已有数据直接跳过不覆盖
            if (hasAnyChecked) {
                return { status: 'skipped', reason: '表单已有评教数据' };
            }
            const fillRes = fillDocumentForm(doc, mode, false);
            if (!fillRes.ok) {
                return { status: 'skipped', reason: fillRes.message };
            }
        } else {
            // 正式提交模式：保留已有合规选项，若未填满或误选全相同则按策略补填
            if (!isAllChecked || isAllSameColumn(groups)) {
                const fillRes = fillDocumentForm(doc, mode, false);
                if (!fillRes.ok) {
                    return { status: 'skipped', reason: fillRes.message };
                }
            } else {
                ensureCommentFilled(doc, false);
            }
        }

        const submitFlag = isSubmit ? '1' : '0';
        const issubmitInput = form.querySelector('#issubmit, input[name="issubmit"]');
        if (issubmitInput) {
            issubmitInput.value = submitFlag;
        }

        // 兼容 pjzlb 特殊提交地址
        let saveAction = form.getAttribute('action') || '/jsxsd/xspj/xspj_save.do';
        const pjzlbMatch = html.match(/var\s+pjzlb\s*=\s*['"]([^'"]*)['"]/);
        if (pjzlbMatch && (pjzlbMatch[1] === '1' || pjzlbMatch[1] === '2')) {
            saveAction = '/jsxsd/xspj/jsskpj_save.do?pjzlb=';
        }
        const saveUrl = new URL(saveAction, location.origin).href;

        const params = serializeFormToParams(form);
        params.set('issubmit', submitFlag);

        const saveResp = await fetch(saveUrl, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            },
            body: params.toString(),
        });

        if (!saveResp.ok) {
            throw new Error(`${isSubmit ? '提交' : '保存'}失败 (HTTP ${saveResp.status})`);
        }
        const saveText = await saveResp.text();
        if (
            saveText.includes('请不要选相同一项') ||
            saveText.includes('每项指标都必须选择') ||
            saveText.includes('请填写建议')
        ) {
            throw new Error('表单校验未通过，请手动检查');
        }

        return { status: isSubmit ? 'submitted' : 'saved' };
    }

    function initListPage() {
        injectStyles();

        let currentMode = getPref(STORAGE_KEY_MODE, 'high');
        if (!MODES[currentMode]) currentMode = 'high';
        let isRunning = false;

        const items = parseListItems();
        const unratedItems = items.filter((it) => !it.hasSavedData);
        const ratedItems = items.filter((it) => it.hasSavedData);
        const unsubmittedItems = items.filter((it) => !it.isSubmitted);
        const allSubmitted = items.length > 0 && unsubmittedItems.length === 0;

        const pjrs = document.getElementById('pjrs')?.value;
        const myyprs = document.getElementById('myyprs')?.value;

        const panel = document.createElement('div');
        panel.id = 'csu-eval-panel';
        panel.innerHTML = `
            <div class="ceh-header" title="点击展开/收起">
                <span>中南大学自动评教助手</span>
                <span class="ceh-toggle">收起</span>
            </div>
            <div class="ceh-body">
                <div class="ceh-row">
                    <div class="ceh-label">打分策略</div>
                    <div class="ceh-mode-group">
                        <button type="button" class="ceh-mode-btn" data-mode="high">极高分</button>
                        <button type="button" class="ceh-mode-btn" data-mode="medium">中等</button>
                        <button type="button" class="ceh-mode-btn" data-mode="random">随机</button>
                    </div>
                    <div class="ceh-desc" id="ceh-mode-desc"></div>
                </div>
                <div class="ceh-progress-wrap" id="ceh-progress-wrap">
                    <div class="ceh-progress-bar" id="ceh-progress-bar"></div>
                </div>
                <div class="ceh-status" id="ceh-list-status">初始化中…</div>
                <div class="ceh-actions">
                    <button type="button" class="ceh-btn ceh-btn-primary" id="ceh-btn-auto-save">自动评教并保存（仅未评）</button>
                    <button type="button" class="ceh-btn ceh-btn-danger" id="ceh-btn-submit-all">手动全部提交（逐门提交）</button>
                </div>
                <div class="ceh-tip">提示：自动评教仅执行「保存」；点击「手动全部提交」将进入每门未提交课程逐个正式提交（绕开列表页原生按钮 bug），提交后不可修改。</div>
            </div>
        `;
        document.body.appendChild(panel);

        const header = panel.querySelector('.ceh-header');
        const toggleText = panel.querySelector('.ceh-toggle');
        const modeBtns = Array.from(panel.querySelectorAll('.ceh-mode-btn'));
        const modeDesc = panel.querySelector('#ceh-mode-desc');
        const progressWrap = panel.querySelector('#ceh-progress-wrap');
        const progressBar = panel.querySelector('#ceh-progress-bar');
        const statusBox = panel.querySelector('#ceh-list-status');
        const btnAutoSave = panel.querySelector('#ceh-btn-auto-save');
        const btnSubmitAll = panel.querySelector('#ceh-btn-submit-all');

        header.addEventListener('click', () => {
            panel.classList.toggle('collapsed');
            toggleText.textContent = panel.classList.contains('collapsed') ? '展开' : '收起';
        });

        function setStatus(text, type = '') {
            statusBox.textContent = text;
            statusBox.className = `ceh-status${type ? ` ${type}` : ''}`;
        }

        function renderMode() {
            modeBtns.forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.mode === currentMode);
            });
            modeDesc.textContent = MODES[currentMode].desc;
        }

        modeBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                if (isRunning) return;
                currentMode = btn.dataset.mode;
                setPref(STORAGE_KEY_MODE, currentMode);
                renderMode();
            });
        });

        renderMode();

        if (unratedItems.length === 0) {
            btnAutoSave.disabled = true;
            btnAutoSave.textContent = '暂无未评课程';
        }

        if (allSubmitted) {
            btnSubmitAll.disabled = true;
            btnSubmitAll.textContent = '已全部提交';
        }

        async function runBatchTask(targets, isSubmit) {
            if (isRunning || targets.length === 0) return;
            isRunning = true;
            btnAutoSave.disabled = true;
            btnSubmitAll.disabled = true;
            progressWrap.style.display = 'block';
            progressBar.style.width = '0%';

            const actionName = isSubmit ? '逐个提交' : '自动评教并保存';
            if (!isSubmit) {
                const sessionKey = SESSION_KEY_RAN_PREFIX + location.pathname + location.search;
                sessionStorage.setItem(sessionKey, '1');
            }

            let okCount = 0;
            let skippedCount = 0;
            let failedCount = 0;

            for (let i = 0; i < targets.length; i++) {
                const item = targets[i];
                const pct = Math.round(((i + 1) / targets.length) * 100);
                setStatus(`正在${actionName} (${i + 1}/${targets.length})：${item.teacher}…`);

                try {
                    const res = await processSingleCourse(item, currentMode, isSubmit);
                    if (res.status === 'saved' || res.status === 'submitted') {
                        okCount++;
                    } else {
                        skippedCount++;
                    }
                } catch (err) {
                    failedCount++;
                    console.error(`[中南大学评教助手] ${actionName}失败:`, item.teacher, err);
                }

                progressBar.style.width = `${pct}%`;
                if (i < targets.length - 1) {
                    await sleep(350);
                }
            }

            isRunning = false;
            if (failedCount === 0 && okCount > 0) {
                setStatus(
                    `${actionName}完成！成功 ${okCount} 门${skippedCount ? `，跳过 ${skippedCount} 门` : ''}，正在刷新页面…`,
                    'success'
                );
                await sleep(800);
                location.reload();
            } else {
                if (unratedItems.length > 0) btnAutoSave.disabled = false;
                if (!allSubmitted) btnSubmitAll.disabled = false;
                setStatus(
                    `${actionName}结束：成功 ${okCount}、跳过 ${skippedCount}、失败 ${failedCount}。可手动刷新页面查看。`,
                    failedCount > 0 ? 'warn' : 'success'
                );
            }
        }

        btnAutoSave.addEventListener('click', () => {
            runBatchTask(unratedItems, false);
        });

        btnSubmitAll.addEventListener('click', () => {
            if (isRunning || unsubmittedItems.length === 0) return;
            const ok = confirm(
                `即将把当前列表中的 ${unsubmittedItems.length} 门未提交课程逐个正式提交（保留已保存的选项）。\n提交后将无法修改，确认继续吗？`
            );
            if (!ok) return;
            runBatchTask(unsubmittedItems, true);
        });

        // 组装基础统计文本
        const statsParts = [
            `共 ${items.length} 门`,
            `已评 ${ratedItems.length} 门`,
            `未提交 ${unsubmittedItems.length} 门`,
        ];
        if (pjrs !== undefined && myyprs !== undefined) {
            statsParts.push(`很满意 ${myyprs}/${pjrs}`);
        }
        const statsText = statsParts.join(' · ');

        // 自动执行判定：只有当存在未评课程，且当前页面尚无任何评教数据、且本会话未自动跑过时，才自动开始
        const sessionKey = SESSION_KEY_RAN_PREFIX + location.pathname + location.search;
        const alreadyAutoRan = sessionStorage.getItem(sessionKey) === '1';

        if (items.length === 0) {
            setStatus('未检测到评教课程列表', 'warn');
        } else if (allSubmitted) {
            setStatus(`${statsText} · 已全部提交完成`, 'success');
        } else if (ratedItems.length > 0) {
            setStatus(
                unratedItems.length > 0
                    ? `${statsText}。检测到已有评教数据，未自动重跑；如需补评或全部提交请点下方按钮。`
                    : `${statsText}。全部课程已保存，核对无误后请点击「手动全部提交」。`,
                unratedItems.length > 0 ? 'warn' : 'success'
            );
        } else if (alreadyAutoRan) {
            setStatus(`${statsText}。本会话已运行过自动评教，如需重试请手动点击下方按钮。`, 'warn');
        } else {
            setStatus(`${statsText} · 即将自动开始评教并保存…`);
            setTimeout(() => runBatchTask(unratedItems, false), 500);
        }
    }

    // ==================== 入口路由 ====================
    const path = location.pathname;
    if (path.includes('/xspj/xspj_edit')) {
        initEditPage();
    } else if (path.includes('/xspj/xspj_list')) {
        initListPage();
    }
})();
