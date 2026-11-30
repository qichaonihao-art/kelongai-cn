# 摆件固定一体：框架回滚点

每次修改摆件生成视频的方向、提示词、参考图提交或对应界面前，先在下方增加一条“修改前”记录，写明北京时间、Git 提交号、方向总数、涉及文件和这些文件是否有未提交修改。若相关文件有未提交修改，先把修改前的原文件复制到 `docs/ornament-checkpoints/YYYYMMDD-HHMM/`，再开始编辑；只记提交号不足以恢复未提交内容。修改后补充测试、结果及回滚方法。请勿用整个仓库的 `git reset` 回滚，以免覆盖其他模块或同事的工作。

## 已确认的基准

| 状态 | 时间（北京时间） | 版本 | 方向数 | 说明 |
| --- | --- | --- | ---: | --- |
| 用户反馈基本正常 | 2026-11-30 | `b922915` | 44 | 恢复到 2026-11-28 11:12 提交 `ca88a0f` 的摆件文件；它是 11 月 28 日 14:30–15:07 生成效果较好时段前最后可追溯的提交。摆件测试与前端构建通过。 |

本基准的摆件文件：`legacy-project/ornament-creative.mjs`、`legacy-project/test-ornament-creative.mjs`、`frontend-google-ui/src/pages/CreativeCreationPage.tsx`、`docs/ornament-ai-material-frameworks.md`。后端摆件接口位于共享的 `legacy-project/server.mjs`，回滚时只恢复摆件相关片段，保留同文件中其他模块的改动。`b922915` 也含视频素材库的一处无关改动，因此不要直接将整个仓库重置到该提交。

## 后续修改记录

在下一次修改前新增：`时间 | 修改前提交 | 涉及文件及未提交状态 | 方向数 | 计划修改`。完成后在同一条下补充：`修改后提交或文件状态 | 验证结果 | 回滚到修改前的办法`。

### 2026-11-30 20:30（北京时间）· 修改前

- 基线：Git `a78af8d`，摆件 44 个方向。用户反馈原新年主题只有一种固定装修效果；计划让新年主题叠加可选的装修风格，贯穿手动、批量和续做。
- 涉及文件：`frontend-google-ui/src/pages/CreativeCreationPage.tsx`、`frontend-google-ui/src/lib/creative.ts`、`legacy-project/server.mjs`、`legacy-project/test-ornament-creative.mjs`、本记录。源文件中只有 `server.mjs` 在修改前有其他模块的未提交更改；已原样复制到 `docs/ornament-checkpoints/20261130-2030/server.mjs`。其余源文件修改前与 `a78af8d` 一致，可按该提交恢复。
- 回滚时只撤销本次新增的节日组合逻辑，不覆盖 `server.mjs` 中已存在的视频素材库分类改动。

### 2026-11-30 20:30（北京时间）· 修改后

- 仍为 44 个摆件方向，未改方向本体。新年主题可选 10 种现有装修风格；普通装修风格不带春节元素。装修选择传入创意方案、单条视频提示词和批量运行的 plan；历史续做恢复同一选择。旧新年记录默认现代简约。
- 验证：`node legacy-project/test-ornament-creative.mjs` 通过，覆盖现代简约和东方轻奢两种新年组合及单独现代轻奢不带节庆；`npm run build` 通过。`npm run lint` 仍在未改动的 `DouyinDownloaderPage.tsx` 报 5 处现存类型错误（`hasAudio` 和 `AnimatePresence` 的 `className`），本次涉及的文件无新报错。
- 当前为工作区未提交状态。需要撤销本次时，相关前端和测试文件仅撤销本次差异；`server.mjs` 从上面的快照对比，只去除本次的风格组合片段，保留原有未提交改动。请勿重置整个仓库。
