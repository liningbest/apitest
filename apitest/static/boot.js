async function init() {
  applyTheme(store.get('theme', 'auto'));
  await loadConfig();
  const id = store.get('active');
  if (id) {
    try {
      const snap = await api('/api/run/' + id);
      attachRun({ id, targets: snap.targets, per_target_total: snap.meta.rounds });
      syncRun(snap);
    } catch (e) {
      if (e.status === 404) store.set('active', null);
      err(e);
    }
  }
  for (const k of ['m', 'lab']) if (store.get(k + '.job')) watchJob(k);
  route();
}
window.addEventListener('unhandledrejection', (e) => err(e.reason));
init().catch(err);
