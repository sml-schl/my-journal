// Außerhalb von Claude: Speicher auf dem Gerät (IndexedDB) mit derselben Schnittstelle, die app.js erwartet
if (!window.claude?.use && isSecureContext) {
  const open = new Promise((ok, no) => {
    const q = indexedDB.open("runde", 1);
    q.onupgradeneeded = () => { q.result.createObjectStore("docs"); q.result.createObjectStore("pics"); };
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
  const run = async (store, mode, f) => { const t = (await open).transaction(store, mode), q = f(t.objectStore(store)); return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
  const all = async (store, range) => { const [k, v] = await Promise.all([run(store, "readonly", s => s.getAllKeys(range)), run(store, "readonly", s => s.getAll(range))]); return k.map((x, i) => [x, v[i]]); };
  const urls = {}, sizes = {};
  const api = {
    db: async () => ({
      doc: k => ({set: v => run("docs", "readwrite", s => s.put(v, k)), delete: () => run("docs", "readwrite", s => s.delete(k))}),
      collection: c => ({onSnapshot: (f, fail) => all("docs", IDBKeyRange.bound(c + "/", c + "/\uffff")).then(l => f({docs: l.map(([k, v]) => ({id: k.slice(c.length + 1), data: () => v})), metadata: {fromCache: false}}), fail)})
    }),
    assets: async () => {
      const keep = (id, b) => { urls[id] = URL.createObjectURL(b); sizes[id] = b.size; };
      for (const [k, b] of await all("pics")) keep(k, b);
      return {src: id => urls[id] || "", size: () => Object.values(sizes).reduce((x, y) => x + y, 0), upload: async (b, id = "p" + Date.now()) => { await run("pics", "readwrite", s => s.put(b, id)); keep(id, b); return {id}; }, delete: async id => { delete sizes[id]; await run("pics", "readwrite", s => s.delete(id)); }};
    },
    downloads: async () => ({save: async ({filename, data}) => {
      const f = new File([data], filename, {type: {zip: "application/zip", ics: "text/calendar"}[filename.split(".").pop()]});
      if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({files: [f]})) return navigator.share({files: [f]}).catch(e => { throw {code: e.name === "AbortError" ? "declined" : e.name}; });
      const a = Object.assign(document.createElement("a"), {href: URL.createObjectURL(f), download: filename}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
    }})
  };
  window.claude = {local: true, use: n => api[n] ? api[n]() : Promise.resolve(null)};
  navigator.storage?.persist?.();
  navigator.serviceWorker?.register("sw.js");
}
