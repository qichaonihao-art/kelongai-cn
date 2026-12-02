# 摆件固定一体：框架回滚点

每次修改摆件生成视频的方向、提示词、参考图提交或对应界面前，先在下方增加一条“修改前”记录，写明北京时间、Git 提交号、方向总数、涉及文件和这些文件是否有未提交修改。若相关文件有未提交修改，先把修改前的原文件复制到 `docs/ornament-checkpoints/YYYYMMDD-HHMM/`，再开始编辑；只记提交号不足以恢复未提交内容。修改后补充测试、结果及回滚方法。请勿用整个仓库的 `git reset` 回滚，以免覆盖其他模块或同事的工作。

## 已确认的基准

| 状态 | 时间（北京时间） | 版本 | 方向数 | 说明 |
| --- | --- | --- | ---: | --- |
| 用户反馈基本正常 | 2026-11-30 | `b922915` | 44 | 恢复到 2026-11-28 11:12 提交 `ca88a0f` 的摆件文件；它是 11 月 28 日 14:30–15:07 生成效果较好时段前最后可追溯的提交。摆件测试与前端构建通过。 |

本基准的摆件文件：`legacy-project/ornament-creative.mjs`、`legacy-project/test-ornament-creative.mjs`、`frontend-google-ui/src/pages/CreativeCreationPage.tsx`、`docs/ornament-ai-material-frameworks.md`。后端摆件接口位于共享的 `legacy-project/server.mjs`，回滚时只恢复摆件相关片段，保留同文件中其他模块的改动。`b922915` 也含视频素材库的一处无关改动，因此不要直接将整个仓库重置到该提交。

## 后续修改记录

### 2026-12-02 15:17（北京时间）· 按动作角色拆分提示词修改前

- 基线：Git `d0e4e57`，工作区干净；摆件仍为 44 个方向，前 42 个方向无人、单人、多人各 14 个。涉及 `legacy-project/ornament-creative.mjs`、`legacy-project/server.mjs`、`legacy-project/test-ornament-creative.mjs`、`frontend-google-ui/src/pages/CreativeCreationPage.tsx` 和本记录，修改前均无未提交更改。
- 方向 03 最终提示词已包含每镜 0 人、首帧原位站稳，但 8 秒视频仍出现多人搬放及聊天。计划针对方向拆分静物陈列、背景人物、单人落台、双人交接和红布揭幕的动作语义，移除与本方向不相关的搬运/人物示例；继续保留原产品结构、尺寸、参考图和人数配比。回滚只撤销本次片段，不重置仓库；10:37 前专用备份仍保留。

### 2026-12-02 · 按动作角色拆分提示词修改后

- 44 个方向数量和前 42 个方向的 14/14/14 人数配比未改。静态陈列方向从首帧原位摆放，人物仅在指定背景活动；无人方向剔除人物服装、托扶落台的共用示例，只让指定镜头、光线和场景变化。02 号保留一人落台、41 号保留双人交接，29 号只移动红布，43 号只在侧方讲解；原产品档案、背板、支架、尺寸、参考图约束仍保留。
- 创意方案请求也限制动作的归属。手动和批量提交付费视频前，若静态方向创意正文明确要求移动摆台，或无人方向明确要求人物/手，则返回具体冲突原因；已有旧提示词在提交时重新套用方向专属规则。方案缓存版本升为 5，避免新批次复用旧摘要。
- 验证：`node legacy-project/test-ornament-creative.mjs`、`node --check legacy-project/ornament-creative.mjs`、`node --check legacy-project/server.mjs`、前端 `npm run build` 和 `git diff --check` 通过；覆盖方向 02、03、29、41、43、44，以及手动与批量拒绝矛盾提示词。尚未真实调用收费视频模型，文本检查仅能发现明确冲突，不能保证模型逐镜完全遵守。
- 当前工作区未提交或部署。撤销时以 `d0e4e57` 对照本次五个文件的差异，仅撤销上述动作、提交检查和缓存版本片段，保留其他新增修改；10:37 前备份与原有回滚点不要动。

### 2026-12-02 14:39（北京时间）· 跨镜头人数约束修改前

- 基线：Git `84bc4d5`，工作区干净；前 42 个方向仍为无人、单人、多人各 14 个。涉及 `legacy-project/ornament-creative.mjs`、`legacy-project/server.mjs`、`legacy-project/test-ornament-creative.mjs`、本记录，修改前均无未提交更改。
- 线上四个 10 条批次已验证创意方案与已保存提示词含新版人数标记；实际方向 03 的四镜分别出现 1/4/2/0 人，方向 04 的三镜出现 2/3/4 人。方向 03 已保存创意正文明确要求整条视频无人、一镜到底，表明视频模型切镜后没有稳定沿用人数限制。此次仅加强前 42 个方向在实际提交文本中的逐镜人物约束；不更改固定摆件本体、参考图、支架或既有镜头连续性规则。

### 2026-12-02 · 跨镜头人数约束修改后

- 44 个方向及原摆件产品、背板、支架和参考图约束保持不变。对前 42 个有人数类别的方向，在提交视频模型的创意正文末尾加入逐镜头人数锁定：无人逐镜为零人；单人只能是同一人；多人按原框架指定总人数，每镜可只出现其中一部分。原正文不改写；重复包装提示词不会重复追加规则。
- 创意差异比较与多样性摘要忽略这条固定规则，避免把共有约束误判成场景相似。人工及批量提交沿用原流程。
- 验证：`node legacy-project/test-ornament-creative.mjs` 和 `git diff --check` 通过；覆盖方向 03、04、05、20 与批量提交的约束传递。尚未用真实视频模型生成成片，提示词约束不能保证模型逐镜严格遵循。
- 当前仅在工作区修改，未提交或部署。若需撤回，只撤销本条对应的 `ornament-creative.mjs`、`server.mjs`、`test-ornament-creative.mjs` 片段并保留别的后续修改；基线为 `84bc4d5`，不得重置整个仓库。

### 2026-12-02 10:42（北京时间）· 场景与人物配比修改前

- 基线：Git `c0b3bfc`；摆件方向 44 个，前 42 个待调整。涉及 `legacy-project/ornament-creative.mjs`、`frontend-google-ui/src/pages/CreativeCreationPage.tsx`、`docs/ornament-ai-material-frameworks.md` 和本记录，修改前均无未提交更改。`c0b3bfc` 仅提交了下述 10:37 前备份与记录，摆件运行源码与 `f8add80` 一致。
- 只调整前 42 个方向的空间环境、背景人物数量与活动及相应方案缓存版本；保留后 2 个方向与现有产品实体、参考图和支架规则。恢复时以 `20261202-before-1037-f8add80/` 的文件为依据，对共享前端页面仅恢复本次摆件相关差异，不覆盖其他模块。

### 2026-12-02 · 场景与人物配比修改后

- 当前工作区未提交。前 42 个方向分别为无人、单人、多人各 14 个，前 10、20、30 个方向的数量分别为 3/4/3、6/7/7、8/11/11；35—40 号局部特写仍无人，43—44 号未改。第 29 号仍只揭红布且产品和支架原位不动，揭幕者在台面侧方可见。多人家庭框架写明代际和男女组合；新增的 `castType` 只约束可见人数，不改变产品档案。
- `ornamentFrameworkVersion` 从 3 升为 4，以免新批次复用旧场景方案；同步更新框架文档与 `legacy-project/test-ornament-creative.mjs` 的人数分布和揭幕测试。`ORNAMENT_STRUCTURE_VERSION`、`ORNAMENT_STRUCTURE_RULE`、`ORNAMENT_SHOT_CONTINUITY_RULE` 与备份逐字一致，未改参考图路由、背板、支架及真实尺寸约束。
- 验证：`node legacy-project/test-ornament-creative.mjs`、前端 `npm run build`、`git diff --check` 通过；未提交付费模型任务，也未查看真实新成片。需要恢复时以 10:37 前备份比较本次 5 个改动文件，仅回退本次摆件场景、人数、缓存版本、测试和文档差异，保留同文件未来其他改动；不要重置整个仓库。

### 2026-12-02 10:38（北京时间）· 用户指定的 10:37 前摆件基线备份

- 基线：Git `f8add80`（提交时间 2026-12-02 10:16:50 +08:00），摆件固定一体共 44 个方向。核对时工作区干净，相关文件均无未提交修改；因此这份提交的文件内容就是 10:37 前可验证的版本。
- 已把 `legacy-project/ornament-creative.mjs`、其直接依赖 `legacy-project/ornament-size.mjs`、`legacy-project/server.mjs`、`legacy-project/test-ornament-creative.mjs`、`frontend-google-ui/src/pages/CreativeCreationPage.tsx`、`frontend-google-ui/src/lib/creative.ts`、`docs/ornament-ai-material-frameworks.md` 原样存到 `docs/ornament-checkpoints/20261202-before-1037-f8add80/`，并保存 `SHA256SUMS` 供核对。备份包含共享文件，只用于比对摆件相关代码，不能整体覆盖未来的其他模块修改。
- 用户指定的恢复口令：“把摆件固定一体的框架版本恢复到 2026 年 12 月 2 日 10:37 以前的版本”。执行时以此备份中的 `ornament-creative.mjs` 的 44 个框架为基线，按当时需要恢复的摆件相关范围处理；对 `server.mjs`、前端页面等共享文件只回退摆件相关差异，保留之后其他功能的改动。恢复后核对方向数与相关验证，不对整个仓库执行 `git reset`。
- 当前仅创建基线备份与本条记录；未修改框架或生成逻辑。后续实际修改前仍需按本文件顶部流程记录该次修改前的状态。

### 2026-11-30 22:53（北京时间）· 修改前

- 基线：Git `14a0247ae4571aa83ba2771ccd1bd60204fc5164`，摆件 44 个方向。计划只优化“元素替换”右侧视频生成失败、刷新后恢复提示词与正背面图的流程，不修改方向本体。
- 涉及文件：`frontend-google-ui/src/pages/CreativeCreationPage.tsx` 与本记录。页面文件修改前无未提交更改；本记录也无未提交更改，无需额外源文件快照。其他文件已有独立的未提交 504 诊断改动，本次保留。

### 2026-11-30 22:57（北京时间）· 修改后

- 当前为工作区未提交状态。摆件元素替换同步提示词时，先在浏览器保存文字和时长，再保存本款正面、背面及选传侧面的图片历史 ID；右侧手动修改后提交视频时也会更新草稿。刷新后点击“恢复上次摆件替换”可恢复文字和图片；若历史图片不可用，可在右侧补传对应正背面。右侧仍检查摆件提示词、正背面标签及禁止额外普通图片，后端仍验证本款正背面图片。
- 验证：`npm run build` 通过；`node legacy-project/test-ornament-creative.mjs` 通过；`git diff --check` 通过。`npm run lint` 仅报告未改动的 `DouyinDownloaderPage.tsx` 中现存 5 处类型错误，本次页面无新增类型错误。未执行线上浏览器或真实模型付费提交。
- 回滚仅撤销本次 `CreativeCreationPage.tsx` 的草稿恢复、补图和提示文案变动，以及本条记录；保留其余模块及既有 504 诊断的未提交修改。方向总数仍为 44。

在下一次修改前新增：`时间 | 修改前提交 | 涉及文件及未提交状态 | 方向数 | 计划修改`。完成后在同一条下补充：`修改后提交或文件状态 | 验证结果 | 回滚到修改前的办法`。

### 2026-11-30 20:30（北京时间）· 修改前

- 基线：Git `a78af8d`，摆件 44 个方向。用户反馈原新年主题只有一种固定装修效果；计划让新年主题叠加可选的装修风格，贯穿手动、批量和续做。
- 涉及文件：`frontend-google-ui/src/pages/CreativeCreationPage.tsx`、`frontend-google-ui/src/lib/creative.ts`、`legacy-project/server.mjs`、`legacy-project/test-ornament-creative.mjs`、本记录。源文件中只有 `server.mjs` 在修改前有其他模块的未提交更改；已原样复制到 `docs/ornament-checkpoints/20261130-2030/server.mjs`。其余源文件修改前与 `a78af8d` 一致，可按该提交恢复。
- 回滚时只撤销本次新增的节日组合逻辑，不覆盖 `server.mjs` 中已存在的视频素材库分类改动。

### 2026-11-30 20:30（北京时间）· 修改后

- 仍为 44 个摆件方向，未改方向本体。新年主题可选 10 种现有装修风格；普通装修风格不带春节元素。装修选择传入创意方案、单条视频提示词和批量运行的 plan；历史续做恢复同一选择。旧新年记录默认现代简约。
- 验证：`node legacy-project/test-ornament-creative.mjs` 通过，覆盖现代简约和东方轻奢两种新年组合及单独现代轻奢不带节庆；`npm run build` 通过。`npm run lint` 仍在未改动的 `DouyinDownloaderPage.tsx` 报 5 处现存类型错误（`hasAudio` 和 `AnimatePresence` 的 `className`），本次涉及的文件无新报错。
- 当前为工作区未提交状态。需要撤销本次时，相关前端和测试文件仅撤销本次差异；`server.mjs` 从上面的快照对比，只去除本次的风格组合片段，保留原有未提交改动。请勿重置整个仓库。
