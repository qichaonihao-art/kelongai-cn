import assert from 'node:assert/strict';
import test from 'node:test';
import {autoSaveVideo} from './src/lib/videoAutoSave';
import {getVideoLibraryFolders} from './src/lib/videoLibrary';
import {resolvePaintingVideoLibraryFolder} from './src/lib/paintingVideoLibraryFolder';

test('automatic imports use the verified folder, remember success and never blindly repeat an uncertain POST', async t => {
  const entries = new Map<string,string>();
  const storage = {
    getItem: (key:string) => entries.get(key) ?? null,
    setItem: (key:string, value:string) => entries.set(key, value),
  } as unknown as Storage;
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const imports: unknown[] = [];
  let list: unknown = ['背靠金山','弥勒佛'];
  let savedBytes = 42;
  globalThis.fetch = async (url, options) => {
    assert.equal(options?.credentials, 'include');
    if (url === '/api/video-library/folders') return Response.json({folders:list});
    assert.equal(url,'/api/video-library/import-seedance');
    assert.equal(options?.method,'POST');
    imports.push(JSON.parse(String(options?.body)));
    return Response.json({item:{folderName:'弥勒佛'},sourceBytes:42,savedBytes});
  };
  const run = (taskId:string) => autoSaveVideo({taskId}, async () => (await resolvePaintingVideoLibraryFolder({
    folders:await getVideoLibraryFolders(), requireMatch:true, lastFolder:'背靠金山',
    target:{replaceFrom:'背靠金山',replaceWith:'弥勒佛'},
  })).folder, storage);
  await Promise.all([run('one'),run('one')]);
  assert.deepEqual(await run('one'),{libraryFolder:'弥勒佛'});
  assert.deepEqual(imports,[{taskId:'one',folderName:'弥勒佛',autoEnhance480p:true}]);
  list = ['背靠金山'];
  assert.deepEqual(await run('two'),{autoSave:'manual'});
  list = null;
  assert.deepEqual(await run('three'),{autoSave:'failed'});
  assert.equal(imports.length,1);
  list = ['弥勒佛'];
  savedBytes = 1;
  assert.deepEqual(await run('four'),{autoSave:'failed'});
  assert.deepEqual(await run('four'),{autoSave:'failed'});
  assert.equal(imports.length,2);
});
