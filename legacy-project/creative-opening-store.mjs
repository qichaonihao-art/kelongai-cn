import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function writeOpeningJson(file, data, { backup = false } = {}) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  const backupTemporary = `${temporary}.bak`;
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2), { encoding: 'utf8', flush: true });
    if (backup) {
      try {
        await copyFile(file, backupTemporary);
        await rename(backupTemporary, `${file}.bak`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    await rename(temporary, file);
  } finally {
    await Promise.all([temporary, backupTemporary].map(name => unlink(name).catch(() => {})));
  }
}

export function createCreativeOpeningStore({ file, sanitize }) {
  let writes = Promise.resolve();

  async function load() {
    let raw;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { version: 1, openings: [], appliedCandidates: [] };
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.openings)) throw new Error('爆款开头文库格式异常');
    return {
      version: 1,
      openings: normalize(parsed.openings),
      appliedCandidates: Array.isArray(parsed.appliedCandidates) ? parsed.appliedCandidates : [],
    };
  }

  function normalize(openings) {
    return openings.map(item => sanitize(item)).filter(item => item.openingText)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  function mutate(change, candidateKey) {
    const write = writes.then(async () => {
      const current = await load();
      if (candidateKey && current.appliedCandidates.includes(candidateKey)) {
        return { processed: true, action: 'already_committed' };
      }
      const { openings, result } = await change(current.openings);
      if (openings) {
        const appliedCandidates = candidateKey
          ? [...current.appliedCandidates, candidateKey].slice(-2000)
          : current.appliedCandidates;
        await writeOpeningJson(file, {
          ...current, openings: normalize(openings), appliedCandidates, updatedAt: new Date().toISOString(),
        }, { backup: true });
      }
      return result;
    });
    writes = write.catch(() => {});
    return write;
  }

  return { load, mutate };
}
