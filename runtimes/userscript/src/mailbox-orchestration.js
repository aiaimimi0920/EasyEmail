  function mailboxOpenedAtMs(mailboxEntry) { return parseDateValue(mailboxEntry && mailboxEntry.metadata && mailboxEntry.metadata.notBeforeAt || mailboxEntry && mailboxEntry.openedAt); }
  function mailboxLastCodeObservedAtMs(mailboxEntry) { return parseDateValue(mailboxEntry && mailboxEntry.metadata && mailboxEntry.metadata.lastCodeObservedAt); }
  function codeIdsAtWatermark(metadata) {
    const ids = new Set(Array.isArray(metadata?.lastCodeMessageIds) ? metadata.lastCodeMessageIds : []);
    if (metadata?.lastCodeMessageId != null) ids.add(String(metadata.lastCodeMessageId));
    return ids;
  }
  async function openMailboxUsingProvider(providerKey, settings) { const provider = PROVIDERS[providerKey]; logLine(t('logTryProvider', { provider: providerLabel(providerKey) })); const opened = await provider.openMailbox(provider.getConfig(settings)); const openedAt = new Date().toISOString(); const entry = { id: `${providerKey}:${Date.now()}:${randomHex(6)}`, providerKey, email: opened.email, mailboxData: opened.mailboxData, metadata: { ...(opened.metadata || {}), notBeforeAt: openedAt }, openedAt }; upsertMailbox(entry); state.currentMessages = []; state.currentMessageId = ''; state.historyDetailMode = 'code'; setCurrentCode(''); renderMessages([]); recordProviderSuccess(providerKey, 'open'); showMiniChip('email', opened.email); logLine(t('logOpen', { email: opened.email, provider: providerLabel(providerKey) })); return entry; }
  async function openMailboxAuto(settings) {
    const candidates = settings.providerMode === 'explicit' ? [settings.explicitProviderKey] : orderedProviderCandidates(settings);
    if (!candidates.length) throw new Error(t('logNoProvider'));
    for (const providerKey of candidates) {
      const provider = PROVIDERS[providerKey];
      if (!provider || !provider.isEnabled(settings) || !provider.isConfigured(settings)) continue;
      try {
        return await openMailboxUsingProvider(providerKey, settings);
      } catch (error) {
        recordProviderFailure(providerKey, error, 'open');
        logLine(t('logProviderFailed', { provider: providerLabel(providerKey), detail: String(error.message || error) }), 'error');
      }
    }
    throw new Error(t('logNoProvider'));
  }
  async function loadMailboxMessages(mailboxEntry, settings, isCurrent = () => state.currentMailboxId === mailboxEntry.id) {
    if (!mailboxEntry) throw new Error(t('logNoMailbox'));
    const provider = PROVIDERS[mailboxEntry.providerKey];
    let messages;
    try {
      messages = await provider.listMessages(provider.getConfig(settings), mailboxEntry);
    } catch (error) {
      if (!isCurrent()) return null;
      recordProviderFailure(mailboxEntry.providerKey, error, 'read');
      throw error;
    }
    if (!isCurrent()) return null;
    const direction = String(settings.newestFirst) === 'true' ? -1 : 1;
    const normalized = messages.filter(Boolean).sort((a, b) => direction * ((Date.parse(a.observedAt) || 0) - (Date.parse(b.observedAt) || 0)));
    state.currentMessages = normalized;
    renderMessages(normalized);
    recordProviderSuccess(mailboxEntry.providerKey, 'read');
    logLine(t('logMessages', { count: normalized.length }));
    setJsonOutput({ provider: mailboxEntry.providerKey, messages: normalized });
    return normalized;
  }
  function selectMatchingMessage(messages, settings, mailboxEntry) {
    const last = mailboxLastCodeObservedAtMs(mailboxEntry), earliest = mailboxOpenedAtMs(mailboxEntry) - 1000;
    const seen = codeIdsAtWatermark(mailboxEntry.metadata);
    return messages.find(message => {
      if (!message.extractedCode || !matchesSenderFilter(message, settings.fromContains)) return false;
      const observed = parseDateValue(message.observedAt);
      return observed && (last ? observed > last || (observed === last && !seen.has(String(message.id))) : observed >= earliest);
    }) || null;
  }
  async function readMailboxOnce(mailboxEntry, settings, isCurrent = () => state.currentMailboxId === mailboxEntry.id) {
    const messages = await loadMailboxMessages(mailboxEntry, settings, isCurrent);
    if (!messages || !isCurrent()) return null;
    const matched = selectMatchingMessage(messages, settings, mailboxEntry);
    if (!matched) {
      const hasHistoricalOnly = messages.some(message => message.extractedCode && matchesSenderFilter(message, settings.fromContains));
      state.historyDetailMode = 'code';
      renderMailboxHistory();
      return logLine(hasHistoricalOnly ? t('logReadHistoricalOnly') : t('logReadNone'));
    }
    mailboxEntry.metadata = mailboxEntry.metadata || {};
    // Keep only consumed IDs at the active timestamp; a cursor ordered by ID would skip late arrivals.
    const tied = mailboxLastCodeObservedAtMs(mailboxEntry) === parseDateValue(matched.observedAt) ? codeIdsAtWatermark(mailboxEntry.metadata) : new Set();
    tied.add(String(matched.id));
    mailboxEntry.metadata.lastCodeMessageIds = [...tied];
    mailboxEntry.metadata.lastCodeObservedAt = matched.observedAt;
    mailboxEntry.metadata.lastCodeMessageId = matched.id;
    mailboxEntry.metadata.lastCodeValue = matched.extractedCode;
    upsertMailbox(mailboxEntry);
    setCurrentCode(matched.extractedCode);
    state.historyDetailMode = 'code';
    showMiniChip('code', matched.extractedCode);
    renderMessageDetail(matched);
    logLine(t('logRead', { code: matched.extractedCode }));
    return matched;
  }
  async function pollMailboxUntilCode(mailboxEntry, settings) {
    state.polling = true;
    renderActionState();
    const pollSeconds = Math.max(1, Number.parseInt(settings.pollSeconds, 10) || 3);
    const timeoutSeconds = Math.max(1, Number.parseInt(settings.timeoutSeconds, 10) || 180);
    const deadline = Date.now() + timeoutSeconds * 1000;
    const ownsMailbox = () => !state.stopRequested && state.currentMailboxId === mailboxEntry.id;
    const isCurrent = () => ownsMailbox() && Date.now() < deadline;
    try {
      while (isCurrent()) {
        const matched = await readMailboxOnce(mailboxEntry, settings, isCurrent);
        if (matched) return matched;
        const delay = Math.min(pollSeconds * 1000, deadline - Date.now());
        if (!ownsMailbox() || delay <= 0) break;
        logLine(t('logSleep', { seconds: Math.ceil(delay / 1000) }));
        await sleep(delay);
      }
      if (!ownsMailbox()) return null;
      const timeoutError = new Error(t('logPollTimeout', { provider: providerLabel(mailboxEntry.providerKey), seconds: timeoutSeconds }));
      recordProviderFailure(mailboxEntry.providerKey, timeoutError, 'poll-timeout');
      throw timeoutError;
    } finally {
      state.polling = false;
      renderActionState();
    }
  }
  function selectHistoryMailbox(mailbox, clearMessages = false) {
    if (!mailbox) return;
    const changed = state.currentMailboxId !== mailbox.id;
    state.currentMailboxId = mailbox.id;
    if (changed || clearMessages) {
      state.currentMessages = [];
      state.currentMessageId = '';
    }
    saveMailboxHistory();
  }
  async function onHistoryAction(action, id) {
    const mailbox = state.mailboxHistory.find((item) => item.id === id);
    if (!mailbox) return logLine(t('logMailboxNotFound'), 'error');
    selectHistoryMailbox(mailbox, action !== 'messages');
    const settings = getSettings();
    if (action === 'poll') {
      state.historyDetailMode = 'code';
      renderMailboxHistory();
      return runAction('history-poll', () => pollMailboxUntilCode(mailbox, settings), { polling: true });
    }
    if (action === 'messages') {
      state.historyDetailMode = 'messages';
      renderMailboxHistory();
      return runAction('history-messages', () => loadMailboxMessages(mailbox, settings));
    }
  }
