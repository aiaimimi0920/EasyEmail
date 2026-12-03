  function isWritableField(node) { return !!node && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) && !node.disabled && !node.readOnly && isVisible(node) && !node.closest('#eep-panel') && !node.closest('#eep-mini-bar') && !node.closest('[data-easyemail-ignore="true"]') && !node.closest('form[data-easyemail-ignore]'); }
  function elementDescriptor(node) { const parts = [node.tagName.toLowerCase()]; if (node.id) parts.push(`#${node.id}`); const name = node.getAttribute('name'); if (name) parts.push(`[name='${name}']`); const placeholder = node.getAttribute('placeholder'); if (placeholder) parts.push(`“${placeholder}”`); return parts.join(' '); }
  function collectInputs(scope) { return Array.from(scope.querySelectorAll('input, textarea')).filter(isWritableField); }
  function activeScope() { const active = document.activeElement; const form = active && active.closest ? active.closest('form') : null; return form || document.body; }
  function emailFieldScore(node) { const haystack = [node.type, node.name, node.id, node.placeholder, node.autocomplete, node.getAttribute('aria-label')].map((item) => String(item || '').toLowerCase()).join('\n'); let score = 0; if (node.type === 'email') score += 120; if ((node.autocomplete || '').toLowerCase() === 'email') score += 80; if (/email|e-mail|mail|邮箱|电子邮箱/.test(haystack)) score += 60; return score; }
  function codeFieldScore(node) { const haystack = [node.type, node.name, node.id, node.placeholder, node.autocomplete, node.getAttribute('aria-label')].map((item) => String(item || '').toLowerCase()).join('\n'); let score = 0; if (/otp|one-time|verification|verify|security code|auth code|2fa|验证码|校验码|动态码|口令/.test(haystack)) score += 80; if (node.maxLength && Number(node.maxLength) >= 4 && Number(node.maxLength) <= 10) score += 18; if ((node.inputMode || '').toLowerCase() === 'numeric') score += 12; return score; }
  function findEmailTarget() { const inputs = collectInputs(activeScope()); return [...inputs].sort((a, b) => emailFieldScore(b) - emailFieldScore(a))[0] || null; }
  function otpGroupContainer(node) { if (!node || !node.parentElement) return null; const siblings = Array.from(node.parentElement.querySelectorAll('input')); const similar = siblings.filter((candidate) => isWritableField(candidate) && candidate.maxLength === 1); return similar.length >= 4 ? similar : null; }
  function findCodeTargets() { const inputs = collectInputs(activeScope()); const scored = inputs.map((node) => ({ node, score: codeFieldScore(node) })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score); const top = scored[0] ? scored[0].node : null; if (!top) return { nodes: [], kind: 'single' }; const group = otpGroupContainer(top); return group ? { nodes: group, kind: 'group' } : { nodes: [top], kind: 'single' }; }
  function flashTargets(nodes, tone = 'info') { if (!readBool('highlightTargets')) return; nodes.forEach((node) => { node.classList.add('eep-target-flash', `eep-target-${tone}`); setTimeout(() => node.classList.remove('eep-target-flash', `eep-target-${tone}`), 1400); }); }
  function renderDetectedTargets() { const emailNode = document.getElementById('eep-detected-email'); const codeNode = document.getElementById('eep-detected-code'); if (emailNode) emailNode.textContent = state.detectedTargets.email ? elementDescriptor(state.detectedTargets.email) : t('notFound'); if (codeNode) codeNode.textContent = !state.detectedTargets.code.length ? t('notFound') : state.detectedTargets.kind === 'group' ? `${elementDescriptor(state.detectedTargets.code[0])} × ${state.detectedTargets.code.length}` : elementDescriptor(state.detectedTargets.code[0]); }
  function removeInlineWidget(kind) { const node = document.querySelector(`.eep-inline-widget[data-kind="${kind}"]`); if (node) node.remove(); }
  function getInlineAnchor(kind) { return kind === 'email' ? state.detectedTargets.email : state.detectedTargets.code[0] || null; }
  function placeInlineWidget(widget, anchor) { if (!widget || !anchor) return; const rect = anchor.getBoundingClientRect(); widget.style.top = `${window.scrollY + rect.top - 4}px`; widget.style.left = `${window.scrollX + rect.right + 8}px`; }
  function createInlineWidget(kind) { removeInlineWidget(kind); const widget = document.createElement('div'); widget.className = 'eep-inline-widget'; widget.dataset.kind = kind; widget.innerHTML = kind === 'email' ? `<button data-action="fill-email">${escapeHtml(t('widgetFillEmail'))}</button><button data-action="open-fill">${escapeHtml(t('widgetOpenFill'))}</button>` : `<button data-action="fill-code">${escapeHtml(t('widgetFillCode'))}</button><button data-action="poll-fill">${escapeHtml(t('widgetPoll'))}</button>`; document.body.appendChild(widget); const anchor = getInlineAnchor(kind); if (anchor) placeInlineWidget(widget, anchor); return widget; }
  function syncInlineWidgets() { if (state.detectedTargets.email) placeInlineWidget(document.querySelector('.eep-inline-widget[data-kind="email"]') || createInlineWidget('email'), state.detectedTargets.email); else removeInlineWidget('email'); if (state.detectedTargets.code.length) placeInlineWidget(document.querySelector('.eep-inline-widget[data-kind="code"]') || createInlineWidget('code'), state.detectedTargets.code[0]); else removeInlineWidget('code'); }
  function scheduleDetectTargets() { state.detectedTargets.email = findEmailTarget(); const codeTargets = findCodeTargets(); state.detectedTargets.code = codeTargets.nodes; state.detectedTargets.kind = codeTargets.kind; renderDetectedTargets(); syncInlineWidgets(); }
  function dispatchFieldEvents(node) { node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); }
  function fillNodeValue(node, value) { node.focus(); node.value = value; dispatchFieldEvents(node); }
  function shouldOverwrite(node) { return readBool('forceFillNonEmpty') || !String(node.value || '').trim(); }
  function fillEmailTarget(email) { const target = state.detectedTargets.email || findEmailTarget(); if (!target) return logLine(t('logNoEmailField'), 'error'); if (!shouldOverwrite(target)) return false; fillNodeValue(target, email); flashTargets([target], 'success'); logLine(t('logEmailFilled', { target: elementDescriptor(target) })); return true; }
  function fillCodeTarget(code) { const codeTargets = state.detectedTargets.code.length ? state.detectedTargets : findCodeTargets(); if (!codeTargets.nodes.length) return logLine(t('logNoCodeField'), 'error'); if (!code) return logLine(t('logNoCode'), 'error'); if (codeTargets.kind === 'group') { const chars = Array.from(String(code)); if (chars.length === codeTargets.nodes.length) { codeTargets.nodes.forEach((node, index) => { if (shouldOverwrite(node)) fillNodeValue(node, chars[index] || ''); }); flashTargets(codeTargets.nodes, 'success'); logLine(t('logCodeGroupFilled', { count: codeTargets.nodes.length })); return true; } } const target = codeTargets.nodes[0]; if (!shouldOverwrite(target)) return false; fillNodeValue(target, code); flashTargets([target], 'success'); logLine(t('logCodeFilled', { target: elementDescriptor(target) })); return true; }
  function renderSelectedProviders(settings) {
    const root = document.getElementById('eep-selected-providers');
    if (!root) return;
    const selected = new Set(selectedProviderPool(settings));
    root.innerHTML = Object.keys(PROVIDERS).map((key) => {
      const hint = providerRuntimeHint(key, settings);
      const detail = providerCardStatusDetail(key, settings);
      return `<label class="eep-chip${selected.has(key) ? ' is-selected' : ''}" title="${escapeHtml(detail)}"><input type="checkbox" data-provider-pool="${escapeHtml(key)}" ${selected.has(key) ? 'checked' : ''} /><span>${escapeHtml(providerLabel(key))}</span><small>${escapeHtml(hint)}</small></label>`;
    }).join('');
  }
  function buildModeUi(settings) {
    const autoRow = document.getElementById('eep-row-auto');
    const explicitRow = document.getElementById('eep-row-explicit');
    const isAuto = String(settings.providerMode || DEFAULTS.providerMode) !== 'explicit';
    if (autoRow) autoRow.style.display = isAuto ? '' : 'none';
    if (explicitRow) explicitRow.style.display = isAuto ? 'none' : '';
  }
  function renderActionState() { document.querySelectorAll('#eep-panel button[data-action], #eep-mini-bar button[data-action]').forEach((button) => { const action = button.dataset.action || ''; if (action === 'toggle-panel' || action === 'poll-otp') button.disabled = false; else button.disabled = state.busy; }); const pollButton = document.getElementById('eep-side-poll-btn'); if (pollButton) { pollButton.textContent = state.polling ? '■' : '码'; pollButton.title = state.polling ? t('stop') : t('pollCode'); } }
  async function runAction(name, fn, options = {}) {
    if (state.busy) return;
    state.busy = true; state.polling = Boolean(options.polling); state.stopRequested = false; renderActionState();
    try { return await fn(); }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(message, 'error'); logLine(message, 'error');
    } finally {
      state.busy = false; state.polling = false; renderActionState();
      if (document.getElementById('eep-status')?.dataset.tone !== 'error') setStatus(t('ready'));
    }
  }
  function updateStoredSettingsFromUi() { document.querySelectorAll('[data-setting]').forEach((node) => { const key = node.dataset.setting; if (!key) return; saveSetting(key, node.type === 'checkbox' ? (node.checked ? 'true' : 'false') : (node.value || '')); }); const selected = Array.from(document.querySelectorAll('input[data-provider-pool]:checked')).map((node) => node.dataset.providerPool).filter(Boolean); saveSetting('selectedProvidersCsv', selected.join(',')); }
