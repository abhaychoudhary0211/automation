/**
 * Node custom loader: stub Vite `?raw` and non-JS firmware assets so
 * `esp32Firmware.ts` can load under `node --import tsx` without Vite.
 */
const STUB = new URL('./rawImportStub.empty.js', import.meta.url).href

function shouldStub(specifier, url) {
  const s = String(specifier || '')
  const u = String(url || '')
  if (s.includes('?raw') || u.includes('?raw')) return true
  if (/\.(h|hpp|cpp|c|ino|pem|md|properties)(\?|$)/i.test(s)) return true
  if (/\.(h|hpp|cpp|c|ino|pem|md|properties)$/i.test(u)) return true
  if (u.includes('/firmware/arduino/')) return true
  return false
}

export async function resolve(specifier, context, nextResolve) {
  if (shouldStub(specifier, '')) {
    return { shortCircuit: true, url: STUB }
  }
  try {
    return await nextResolve(specifier, context)
  } catch (e) {
    if (shouldStub(specifier, e?.url || '')) {
      return { shortCircuit: true, url: STUB }
    }
    throw e
  }
}

export async function load(url, context, nextLoad) {
  if (shouldStub('', url)) {
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default "";\n',
    }
  }
  return nextLoad(url, context)
}
