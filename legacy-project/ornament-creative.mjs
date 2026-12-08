import { normalizeOrnamentSize, ornamentSizeRule } from './ornament-size.mjs';
// 固定一体摆台：以32、33号马到成功镜头为主要动作参考。
export const ORNAMENT_RED_CLOTH_DIRECTION = 29;
export const ORNAMENT_PLACEMENT_DIRECTIONS = new Set([1, 2, 18, 20]);
export const ORNAMENT_PLACEMENT_PUSH_DIRECTIONS = new Set([9, 10, 31]);
export const ORNAMENT_HANDOFF_DIRECTIONS = new Set([5, 16, 41]);
export const ORNAMENT_CARRY_REVEAL_DIRECTIONS = new Set([25]);
export const ORNAMENT_HANDOFF_REVEAL_DIRECTIONS = new Set([32]);
export const ORNAMENT_RED_CLOTH_DIRECTIONS = new Set([25, 29, 32]);
export const ORNAMENT_ADJUST_DIRECTIONS = new Set([11]);
export const ORNAMENT_TOUCH_DETAIL_DIRECTIONS = new Set([34]);
export const ORNAMENT_STRUCTURE_VERSION = 'current-product-views-v1';
export const ORNAMENT_STRUCTURE_RULE = '【本款固定一体摆台结构】主体与支撑结构保持固定连接，搬放或转向时整件同步移动，站稳后才撤手。支撑件仅位于产品背面并向后撑地；从正面及前侧角度拍摄时，支撑件完全被主体遮挡在背后、正面不可见，正面下边框直接贴合台面站立，正面无底座、无前托脚、无前伸支架，严禁将图2背面支撑件画到正面或下边框前方。保留本款参考图可见的边框轮廓、颜色、表面、背面和支撑结构。只描述图片能确认的细节；看不准的材质、厚度和连接方式保持未知。产品图案、题字和图内光影留在产品表面，不变为独立实物或动画。保持本款连接和摆放状态，不拆装支撑结构。';
export function ornamentReferenceGuide(hasSide) {
  return `【本款摆件参考图】图1是本款正面，决定正面图案、题字、颜色及可见外形（正面下边框直接落台，正面无任何支架、托脚或底座）。图2是同一款的背面，决定背面颜色、纹理和后置支撑连接；该支撑件仅在背面并向后撑地，正面镜头中完全被挡在背后不可见，严禁把图2的背面支撑画到图1正面下方或前侧。${hasSide ? '图3是同一款的侧面，补充侧沿、厚度和后撑角度。' : '侧沿仅展示正面或背面图能确认的部分。'}结合各角度保留本款实物外观，不复制图片里的背景、手或道具。`;
}
export function ornamentVideoReferenceGuide(hasSide, direction) {
  const guide = ornamentReferenceGuide(hasSide);
  const n = Number(direction);
  if (!n) return guide
    .replace('正面下边框直接落台', '陈列或落稳后正面下边框直接落台，手持交接时由人物托扶')
    .replace('该支撑件仅在背面并向后撑地', '该支撑件仅在背面，手持时与面板同步移动，落稳后向后撑地');
  if (ORNAMENT_PLACEMENT_DIRECTIONS.has(n) || ORNAMENT_PLACEMENT_PUSH_DIRECTIONS.has(n) || ORNAMENT_CARRY_REVEAL_DIRECTIONS.has(n)) return guide
    .replace('正面下边框直接落台', '手持阶段下边框由人物在腰侧托扶，落稳后正面下边框直接落台')
    .replace('该支撑件仅在背面并向后撑地', '该支撑件仅在背面，手持时始终连着面板，落稳后向后撑地');
  if (ORNAMENT_HANDOFF_DIRECTIONS.has(n) || ORNAMENT_HANDOFF_REVEAL_DIRECTIONS.has(n)) return guide
    .replace('正面下边框直接落台', '全程在腰侧由人物托扶交接，下边框不接触台面')
    .replace('该支撑件仅在背面并向后撑地', '该支撑件仅在背面并随面板一起交接，全程不要求接触台面');
  return guide;
}
export const ORNAMENT_SAME_OBJECT_RULE = '【正背同体连续性】图1的正面印刷层与图2的背板属于同一块圆角薄面板的前后两面，金色包边沿同一外框连续；图2可见的固定座和金属丝只连接在这一块背板上。仅按本方向允许的摄影机或人手动作拍摄，面板、边框与后撑始终作为一件实体保持连接。仅当本方向机位实际拍到侧沿或侧后时，从同一外框连续露出图2中实际可见的背板、固定座和支撑形状，不添加另一块独立面板；不为交代图2而强行安排背面镜头。';
export const ORNAMENT_MARKER = '【固定一体摆件物理锁定】';
export const isOrnamentProduct = (profile) => profile?.productType === 'ornament';
export function normalizeOrnamentProfile(profile = {}) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('缺少有效摆件档案');
  if (profile.supportStructure === 'separate') throw new Error('当前摆件仅支持摆台与支架固定一体；分离式托架请勿使用此框架');
  return { ...profile, ...normalizeOrnamentSize(profile), productType: 'ornament', supportStructure: 'fixed', structureVersion: ORNAMENT_STRUCTURE_VERSION };
}
export function requireCurrentOrnamentProfile(profile) {
  if (profile?.structureVersion !== ORNAMENT_STRUCTURE_VERSION) {
    throw Object.assign(new Error('请上传本款正面和背面图，重新分析摆件并生成方案'), { statusCode: 400 });
  }
}
const entries = [
  ["玄关柜归家落台", "人物从入户门侧缓步走近玄关边柜，在腰侧双手稳稳托扶整件摆台，一次轻放到预留空位；摆台下边框贴稳台面、整件立稳后双手撤离并微笑欣赏，随后静留完整摆台与玄关。固定中景，不把产品左右来回搬动。"],
  ["客厅边柜自然落台", "人物只做一次有来由的布置：从边柜旁腰侧托扶整件摆台，轻放到预留空位，摆台下边框贴稳台面、整件立稳后双手撤离；随后静留完整摆台与客厅。固定中景，不把产品从画面左边搬到右边再搬回。"],
  ["书房书架静物陈列", "无人场景，摆台已站稳在书房开放书架旁的宽敞书桌前侧，背景有书架边线与远处窗景；摄影机固定中景，完整摆台始终清晰，少量书册留在远侧，不遮挡产品。"],
  ["家中茶角三代相聚", "摆台已站稳在家中茶角干燥的矮柜前侧，后方祖母、父亲和小女孩分散坐在茶桌两侧；祖母轻放茶杯，父亲侧身倾听，孩子看向祖母，只有一次短暂交流；镜头固定中远景，完整摆台持续清晰，茶具与三人留在背景，不伸手转动产品。"],
  ["乔迁登门赠友交接", "一位来访朋友从玄关一侧迈步走近迎接的主人（走两三步形成自然乔迁赠礼动线），在腰侧双手托扶整件摆台底边与侧边；停步后微笑呈递，主人从底边与侧边接稳后朋友自然撤手，主人继续在腰侧稳稳托住整件展示完整正面并点头致谢。摄影机固定中景，禁止原地贴身互递，不举到胸前摆拍，不追加落台动作；正面无外露支架。"],
  ["玄关空景缓推摆台", "无人场景，摆台从首帧原位站稳在玄关柜，远处入户门、换鞋凳与窄过道形成前后层次；摄影机沿柜面缓缓向产品靠近，末尾停在完整正面而不是突然跳到极近特写。"],
  ["客厅三代生活缓推", "摆台从首帧站稳在客厅边柜前侧，远处祖父坐在沙发一端阅读，母亲在沙发旁整理一只靠垫，男孩从另一侧走到祖父身边停下；只完成这一个短动作，摄影机随后沿柜面缓慢直线靠近完整摆台，三人留在柔焦背景，结尾停在产品完整正面与下边框落台接触。"],
  ["书房空景缓推主图", "无人场景，摆台原位站稳在书房书桌前侧，书桌、侧面书架和远处窗帘形成安静纵深；摄影机从带书桌与书架的中景连续缓推到摆台主图近景，末尾稳定停留。"],
  ["茶室干燥侧落台缓推", "开场茶室主人在茶台干燥一侧腰侧双手托扶整件摆台，一次轻放到空位、确认下边框贴稳立稳后双手撤离并退开半步；等落台与撤手动作彻底完成后，摄影机才沿正面中轴缓慢直线前推至清晰完整摆台正面，末尾稳定停留，不跳切、不侧绕。"],
  ["客厅茶几落台后缓推", "开场人物在客厅茶几前侧腰侧双手托扶整件摆台，一次轻放到空位、确认下边框贴稳立稳后双手撤离并微退；等落台与撤手动作彻底完成后，摄影机才沿正面中轴缓慢直线前推至产品完整正面与下边框落台接触，末尾稳定停留，不跳切、不侧绕。"],
  ["侧方轻扶外框微调摆正", "摆台从首帧已立稳在玄关边柜前侧，人物站在柜旁侧方，双手轻扶摆台左右外框边缘，贴着台面小幅微调摆正约5度（底边始终贴合台面不离桌、不翻转）；摆正后双手自然撤离并微笑欣赏。摄影机固定中景，摆台撤手后原位绝对静止。"],
  ["客厅家人分层扫拍", "摆台站稳在客厅窗旁边柜靠镜头一侧，远处祖母站在窗边看景，父亲与小女孩在沙发旁并肩看一本书；摄影机沿柜边低速横移，产品始终清晰，三人保持柔焦、不伸手碰摆台，末尾稳住。"],
  ["书桌无人纵深扫拍", "无人场景，摆台站稳在书桌前侧，书页合放于远侧，背景书柜与门洞形成前后层次；摄影机沿桌沿缓慢侧移，完整摆台正面不被书册遮挡。"],
  ["家中茶台三代待客", "摆台站稳在家中茶台干燥前侧，背景祖父、女儿与小男孩分处茶席两侧，女儿在远侧放下一只空茶杯后撤手，另外两人自然看向她；摄影机沿茶台短距离侧移，不穿过茶具或热水，最后停在完整摆台。"],
  ["餐边柜三代备餐", "摆台站稳在餐边柜前侧，后方祖母与父亲在餐桌两侧，女孩在远处把一张餐巾放好后撤手，三人不围着产品；摄影机从柜的一侧缓慢横移到产品正面，桌柜与人形成纵深，末尾保留产品完整轮廓和小段台面。"],
  ["商务茶室拜访赠礼", "年轻来访者在茶室一侧迈步走近迎候的年长客户（走两三步形成自然登门拜访动线），在腰侧双手托扶整件摆台底边与侧边；停步后微笑呈递，客户从底边与侧边接稳后年轻来访者自然撤手，客户稳稳托在腰侧展示完整正面。摄影机固定中景，禁止原地贴身互递，不举到胸前摆拍，不追加落台动作；正面无外露支架。"],
  ["窗边侧光陈列扫拍", "无人场景，摆台站稳在窗边柜，侧窗柔光在原有边框上形成自然亮暗；摄影机沿柜面短横移，窗景与柜体保留空间层次，结尾完整正面清晰。"],
  ["书房书桌落台布置", "人物在书房书桌旁从腰侧双手稳稳托扶整件摆台，一次轻放到书桌空位，摆台下边框贴稳台面、整件立稳后双手撤离并自然退半步欣赏；少量书册留在远侧不遮挡。摄影机固定中景，落稳撤手后摆台原位不动。"],
  ["开放书架层板扫拍", "无人场景，摆台站稳在开放书架宽敞层板的前侧，旁边只留少量书册；摄影机在层板外缓慢侧移，以书架边线形成纵深，绝不进入层板内部或遮住产品。"],
  ["客厅圆台展台落台", "女士从客厅一侧缓步走近简洁圆台展台，在腰侧双手稳稳托扶整件摆台，轻放到展台中央空位；摆台下边框贴稳台面、整件立稳后双手撤离并微退半步留给产品，暖白灯光照亮正面。摄影机固定中景，正面无外露支架，落稳后摆台原位不动。"],
  ["客厅三代左前弧移", "摆台站稳在客厅边柜前侧，摄影机从左前约25度沿单程小弧线平稳移至正面，全程保持在摆台正前方、不绕至背面；后方祖父站在窗旁，母亲与男孩在沙发一侧翻看画册，不坐成一排聊天；只有背景动作持续，产品完整正面与下边框贴台状态全程清晰，停住后留出欣赏时间。"],
  ["家中茶角右前弧移", "摆台站稳在家中茶角干燥台面一侧，摄影机从右前约25度沿单程小弧线平稳回到正面，全程保持在摆台正前方、不绕至背面；后方一位成年人安静品茶，杯子远离产品，镜头只作这一次单程弧移，结尾停在完整摆台。"],
  ["展厅双人陈列柜俯降", "摆台站稳在展厅陈列柜，后方一位年长女参观者与一位年轻男讲解者在相隔数步的展板前短暂停留，不靠近产品；摄影机从略高的三分之四角度小幅下降到自然正面，柜体线条与桌面始终交代空间，完整边框与正面贴台状态清晰可见，后撑隐于背后不前露，不夸大顶边厚度。"],
  ["客厅三代茶几机位升起", "摆台站稳在客厅茶几上，后方祖母、父亲与女儿分处沙发和窗边，女儿走到父亲旁停下，三人不围着产品；摄影机仅在正前方从接近桌面的低位缓慢垂直升到自然视线高度，不左右绕行、不绕至背面，后方沙发形成柔和纵深，始终看见完整产品与台面，不钻到框底或背面，正面下边框直接贴合台面、无外露支架。"],
  ["托持盖布摆台落台揭幕", "开场人物在客厅边柜旁腰侧双手稳稳托持着由不透明红布遮盖正面的整件摆台，先一次轻放到柜面空位；待摆台下边框贴稳台面、整件立稳后先撤开一手，另一只手抓住红布上角向上并向侧方连续揭开，真实布料逐渐露出一直位于布下的完整正面摆台，红布被手持带到主体侧外。摄影机固定中景，摆台落稳后原位不动，正面无外露支架，结尾留出完整正面稳定展示。"],
  ["书脊前景揭示阅读角", "书脊固定在镜头一侧略遮产品外沿，摆台已站稳在书房书桌上；后方一位成年人坐在靠窗阅读椅上安静翻过一页。摄影机沿桌边小幅侧移到书脊不挡产品的位置，书和摆台保持原位，仅因机位变化露出完整产品及书房背景后停住。"],
  ["侧窗光下小弧环视", "无人场景，摆台站稳在窗边柜面；摄影机从正面一侧约20度沿单程小弧线平稳移至正前方，全程保持正面清晰、不绕至背面，侧窗的真实亮暗掠过参考图可见的边框，正面图案、边框贴台状态与桌面保持稳定，后撑隐于背后不前露，结尾停住。"],
  ["玄关三代迎归斜扫", "摆台站稳在玄关柜前侧，远处祖母站在门内迎接，父亲带着女孩从门口走到换鞋区后停下，三人不经过产品前方；摄影机沿桌沿斜向短移，门厅和柜面产生自然纵深，完整摆台始终清晰，结尾略靠近正面但不推成局部。"],
  ["红布揭幕展示", "开场摆台已经站稳在台面，正面主图由一块不透明红布遮盖；一位成年人站在台面一侧，一只手抓住红布上角，向上并向侧方连续揭开，真实布料逐渐露出完整摆台；红布最后被手持带到主体侧外，摆台与固定支架全程原位不动，完整正面清楚展示，镜头仅轻推。可换玄关柜、书桌、茶台或陈列柜等场景，红布与揭幕动作保持不变。"],
  ["正面整体推进主图", "无人场景，从完整摆台和少量台面开场，摄影机沿正面缓慢直线前推到真实主图特写，产品原位不动，结尾稳定停留。"],
  ["办公桌落台后缓推", "开场职场人物在办公桌前侧腰侧双手托扶整件摆台，一次轻放到干净空位、确认下边框贴稳立稳后双手撤离并退开半步；等落台与撤手动作彻底完成后，摄影机才沿正面中轴缓慢直线前推至清晰完整摆台正面，末尾稳定停留，不跳切、不侧绕。"],
  ["登门托呈盖布摆台揭幕", "开场年轻来访者在客厅一侧腰侧双手稳稳托持着由不透明红布遮盖正面的整件摆台，先迈步走近迎候的年长主人两三步形成登门赠礼动线；停步后平稳托持，由主人伸手抓住红布上角向上并向侧方连续揭开并拿在侧外，真实布料逐渐露出一直位于布下的完整正面摆台，两人相视微笑。摄影机固定中景，红布全程由手抓持带至侧外，摆台正面朝向镜头且正面无外露支架，禁止原地贴身互递，不追加落台。"],
  ["茶室单人缓退见空间", "摆台原位站稳在茶室边柜，远处一位成年人在茶席后方安静落座；摄影机仅沿正面中轴从完整产品的中近景平稳直线后退至可见茶席、柜体和人物的中远景，不左右绕行、不绕至背面，退到位后稳定停留，产品仍在清晰前景，借纵深而不是扩大实物保持主体感。"],
  ["指尖轻划正面质感特写", "摆台从首帧原位站稳在干净台面，仅一位成年人的一只干净纤细的手入镜（无需露脸）；极近景特写对准摆台正面主图与文字区域，指尖从侧方轻轻贴近表面缓慢轻划过平面主图或题字展示细腻做工，随后手部自然收向侧外；摄影机配合极慢正面微移，平面图案不变成立体实物，摆台全程原位不动，结尾稳住。"],
  ["边框转角细节", "近景展示本款边框可见的转角，镜头沿短段直线边框移到相邻正面图案；接缝与框线稳定，不改变材质和形状。"],
  ["本款背面与支撑结构", "摄影机从侧后方中近景轻微侧移，摆台与固定支撑全程原位不动，展示本款背面照片可见的颜色、表面纹理、固定支撑及其与台面的接触关系；保持连接，不拆装。"],
  ["主纹样近景巡游", "摄影机仅沿本款正面真实主图做一次短距离连续移动，摆台与台面保持原位，保留色彩、笔触与平面图像光影；图案不变成真实浮雕或会动的实物。"],
  ["题字与落款阅读", "摄影机近乎正面沿真实题字短距离横移到可见落款，没有落款则停在题字；摆台和题字原位不动，逐帧文字不改字，不补写宣传词。"],
  ["真实侧沿厚度", "摄影机在正面一侧小角度近景展示参考图可确认的实体侧沿，随后短移到相邻主图；摆台和桌面原位不动，无侧面图时只展示正背图可确认的边缘，不补拍未知角度或猜测厚度。"],
  ["平面表面侧光纹理", "近乎正面以小幅摄影机侧移展示本款真实图面纹理；保持平面印刷属性，只有参考确认的光泽才出现自然微反射。"],
  // 同行视频取样：730 00–04/18–24；431 00–04/20–22/38；617 08–18/26–36。
  ["双人礼赠交接", "成年女儿作为来客（赠送者）从客厅或玄关一侧迈步走近迎接的年长父亲（走两三步形成自然登门赠礼动线），在腰侧双手托扶整件摆台底边与侧边；走近停步后向父亲微笑呈递，父亲从底边与侧边接稳后赠送者自然撤手；父亲继续在腰侧稳稳托住整件，完整正面朝向镜头并点头致谢。摄影机固定中景，只拍这次走近呈递并接稳的完整过程，禁止两人原本贴身原地互递，不举到胸前摆拍，不追加立刻放回同一张桌边的动作；正面无外露支架。"],
  ["家人围看自然交流", "摆台预先站稳在茶几前侧，后方祖父、母亲与小女孩分处沙发两侧和一旁椅子，母亲在远处合上画册后看向祖父，女孩在原位微笑回应；三人不坐成一排反复聊天，双手不搬动产品；前景完整摆台始终清晰，后方人物柔和虚焦，固定机位持续记录这段互动。"],
  ["讲解者俯身指引", "摆台预先站稳在桌面，讲解者站在桌后自然俯身，双手分别停在产品左右两侧的空处摊掌指引，随即收手并看向镜头；不触碰、不遮住正面。镜头固定中近景，清楚保留讲解者面部、双手、摆台完整正面与下边框落台（正面无外露支架）。"],
  ["茶席前景焦点交接", "摆台预先站稳在茶席后侧的干燥台面，开场前景茶杯轻虚化、完整摆台可见；摄影机固定不横移，以一次缓慢连续的对焦将清晰焦点从前景茶杯交给后方摆台，结尾产品完整正面与下边框贴合台面清晰稳定（正面无外露支架），茶具不遮挡主图，也不增添水汽。"],
];
const shotGroups = [
  {"end": 5, "group": "人物与生活场景", "shotRule": "中景或中远景交代真实生活空间与完整摆台，有人物时交代人物位置；有人搬放时人与产品处于相近景深，只有本条指定的第2号允许碰摆台。其余方向摆台从首帧原位站稳、前景清晰，若有背景人物则自然活动且可柔焦；固定机位，不推近、不切特写、不前送产品。指定动作完整结束后留出稳定展示时间。"},
  {"end": 10, "group": "生活场景缓推展示", "shotRule": "开场中景或中远景同时交代完整摆台、台面与后方生活空间；摆台从首帧站稳，背景人物只做本条指定的一件自然事情，不伸手触碰产品。若人物动作有明确终点，先让它完整结束，再让摄影机沿无障碍短路径连续缓推；其余方向背景活动可低强度持续。结尾按本条要求保留完整产品或主图近景，并稳定停留约一秒。全程一镜到底、对焦连续、不跳切或突然加速；人物在远景虚焦不意味着摆台与人同尺寸，不能放大产品、缩小家具或前送产品代替运镜。"},
  {"end": 20, "group": "场景纵深扫拍", "shotRule": "摆台从首帧原位站稳且正面清晰，桌柜与生活空间有真实前后层次。仅当本条写明背景人物时允许人物，人物只在后景做指定活动，不走过产品正面、不伸手搬动摆台；写明无人场景的方向保持无人。摄影机沿指定台面做一次平稳短侧移，完整产品正面、干净下边框和一小段台面持续可见，后撑隐于背后不前露；保留足够场景但不拉成空旷全屋，末段停稳，不加入第二种运镜。"},
  {"end": 28, "group": "场景小弧环视", "shotRule": "摆台原位站稳，完整正面、干净下边框与台面持续可见，后撑隐于背后不前露；仅当本条写明人物时允许后景人物自然活动，不增加搬运动作。摄影机只做本条指定的一次单程小弧移、垂直高度变化或侧移，全程保持在正面约20至25度以内、不绕行至侧后方或背面、不钻进产品、不改变实体尺寸；背景保留空间纵深，起停平稳，末尾停留。"},
  {"end": 34, "group": "产品与空间景别变化", "shotRule": "摆台从首帧原位站稳；仅当本条写明人物时允许人物在后景自然活动，其他方向保持无人。摄影机仅按本条指定路径连续缓推或缓退，既可到近景，也可停在完整产品中景或退至仍以产品为清晰前景的中远景；不能机械地把每条都推进主图特写。产品实体尺寸不变，景别依靠机位变化，平稳起停、连续对焦，结尾停留，不跳切或临时追加动作。"},
  {"end": 40, "group": "局部特写", "shotRule": "无人场景，不添加人物或手；围绕指定图案、文字或真实结构做一次短路径近景展示，不为了交代环境拉成全景，不改变产品比例、材质、结构或添加原图不存在的内容。"},
  {"end": 41, "group": "人物礼赠交接", "shotRule": "赠送者先从侧方自然走近两三步再完成腰侧礼赠交接，形成合理动线，禁止两人贴身原地短距互递；整件及背后固定支撑同步移动，接收者接稳后赠送者撤手，不追加立刻放回同桌动作；正面无外露支架，全程一镜到底，保持真实人物与摆台比例。"},
  {"end": 42, "group": "家人互动陈列", "shotRule": "前景完整产品为清晰视觉主体，背景人物在产品后方留出空间自然互动；固定机位，不推近、不切镜，不移动产品，也不让手挡住正面。"},
  {"end": 43, "group": "人物讲解展示", "shotRule": "讲解者位于已站稳摆台后方，面部与完整产品同时清晰可见，双手仅在产品两侧示意；固定机位，不将产品放大到与人物肩同宽，不以推进或剪辑代替动作。"},
  {"end": 44, "group": "静物景深交接", "shotRule": "无人场景，不添加人物或手；固定机位，以连续自然的对焦变化完成前景茶具到完整摆台的视觉引导，结尾产品始终清楚；不通过移动或缩放产品制造转场。"},
];
// 前42个方向按可见人物数量均分；29号揭幕者位于台面一侧，不能只剩一只孤立的手。
const ornamentCastTypes = [
  'single', 'single', 'none', 'multi', 'multi', 'none', 'multi', 'none', 'single', 'single',
  'single', 'multi', 'none', 'multi', 'multi', 'multi', 'none', 'single', 'none', 'single',
  'multi', 'single', 'multi', 'multi', 'single', 'single', 'none', 'multi', 'single', 'none',
  'single', 'multi', 'single', 'single', 'none', 'none', 'none', 'none', 'none', 'none',
  'multi', 'multi',
];
const ORNAMENT_TWO_PERSON_DIRECTIONS = new Set([5, 16, 23, 32, 41]);
const ORNAMENT_PLACEMENT_DIRECTION = 2;
const ORNAMENT_HANDOFF_DIRECTION = 41;
export const ORNAMENT_FRAMEWORKS = entries.map(([title, action], index) => {
  const directionNumber = index + 1;
  const shot = shotGroups.find(item => directionNumber <= item.end);
  return { directionNumber, title, action, group: shot.group, shotRule: directionNumber === ORNAMENT_RED_CLOTH_DIRECTION ? '' : shot.shotRule, ...(index < ornamentCastTypes.length ? { castType: ornamentCastTypes[index] } : {}) };
});
const ORNAMENT_FIXED_CAMERA_DIRECTIONS = new Set([1, 2, 3, 4, 5, 11, 16, 18, 20, 25, 32, 41, 42, 43, 44]);
const ORNAMENT_SIDE_OR_BACK_DIRECTIONS = new Set([36, 39]);
// 只对摆件视频使用：Wan 的通用四等分运镜规则会与固定机位、先人物后运镜及收尾停留冲突。
export function ornamentWanVideoMotionLock(prompt, direction) {
  const text = String(prompt || '').trim();
  const framework = ornamentPromptFramework(direction);
  const number = framework.directionNumber;
  const mode = ornamentMotionMode(framework);
  const marker = '【本方向摄像机与摆台运动分工】';
  if (text.includes(marker)) return text;
  const fixedCamera = ORNAMENT_FIXED_CAMERA_DIRECTIONS.has(number);
  const allowsSideOrBack = ORNAMENT_SIDE_OR_BACK_DIRECTIONS.has(number);
  const camera = number === 44
    ? '摄影机从首帧至末帧固定在原位，只按框架连续改变对焦；不推拉、横移、环绕或转动摆台来完成焦点交接。'
    : fixedCamera
      ? '摄影机从首帧至末帧固定在原位，不为增加动感而推拉、横移、环绕或转动摆台。'
      : allowsSideOrBack
        ? '摄影机只按本方向固定框架指定的路径平稳移动，允许按本方向拍摄侧沿或侧后视角；收尾需要时间时缩短运镜距离，不要求镜头从第一帧到最后一帧始终运动。'
        : '摄影机只按本方向固定框架指定的路径平稳移动，全程保持在摆台正前方视域内，绝不绕行至摆台侧后方或背面，不为展示图2而增加大角度环绕；人物动作、揭布或收尾需要时间时，缩短运镜距离，不要求镜头从第一帧到最后一帧始终运动。';
  const product = mode === 'placement' || mode === 'placement-push' || mode === 'carry-reveal'
    ? '摆台只在人物双手持续托扶时随手移动；一次落台站稳、双手撤离后，边框与台面的接触点和正面朝向固定，不能自行滑动或转向，严禁在环境不变时让摆台原地溶解或翻面。'
    : mode === 'handoff' || mode === 'handoff-reveal'
      ? '摆台只随本方向指定人物的双手在腰侧托扶交接或持稳揭布，始终有人托扶，不追加落台或无人操作的位移，严禁摆台原地溶解或翻面。'
      : mode === 'adjust'
        ? '摆台仅在人物双手轻扶左右外框时贴着台面做极小幅摆正（不离台、不翻转）；双手撤离后接触点、倾角与朝向完全固定，严禁自行滑动、溶解或翻面。'
        : fixedCamera
          ? '摆台从首帧到结尾与台面的接触点、倾角和朝向固定；桌柜与摆台都不自行移动或转动，严禁在环境不变时让摆台原地溶解、淡入淡出或凭空翻面。'
          : '摆台从首帧到结尾与台面的接触点、倾角和朝向固定；看到不同视角仅来自摄影机移动及透视变化，桌柜与摆台都不自行移动或转动，严禁在环境不变时让摆台原地溶解、淡入淡出或凭空翻面。';
  return `${text}\n\n${marker}\n${camera}${product}`;
}
export function ornamentFramework(direction) {
  const framework = ORNAMENT_FRAMEWORKS[Number(direction) - 1];
  if (!framework) throw new Error(`摆件方向编号必须为1至${ORNAMENT_FRAMEWORKS.length}`);
  return framework;
}
function ornamentPromptFramework(direction) {
  const framework = ornamentFramework(direction);
  // 43、44号保持原框架元数据不变，但实际提示词同样按单人讲解/无人景深处理。
  return framework.castType ? framework : { ...framework, castType: framework.directionNumber === 43 ? 'single' : 'none' };
}
export function ornamentDuration(min = 5, max = 10) {
  const durationMin = Math.max(4, Math.min(15, Math.round(Number(min) || 5)));
  return { durationMin, durationMax: Math.max(durationMin, Math.min(15, Math.round(Number(max) || 10))) };
}
export function ornamentRedClothRule(direction = ORNAMENT_RED_CLOTH_DIRECTION) {
  const n = Number(direction) || ORNAMENT_RED_CLOTH_DIRECTION;
  if (n === 25) return '【红布揭幕动作锁定】第0秒人物在腰侧双手托持着被真实不透明红布遮盖的整件摆台，先一次轻放到边柜空位并立稳，撤开一手后另一只手抓红布上角向上及侧方连续揭开，露出一直位于布下的完整正面摆台。红布由手持续抓持并带到主体侧外，不能凭空消失、淡出或透明化；摆台落稳后原位不动，结尾保留完整正面稳定展示。';
  if (n === 32) return '【红布揭幕动作锁定】第0秒来客在腰侧双手托持着被真实不透明红布遮盖的整件摆台，走近主人两三步后停步托稳，由主人手抓红布上角向上及侧方连续揭开并拿在侧外，露出一直位于布下的完整正面摆台。红布由手持续抓持，不能凭空消失、淡出或透明化；摆台全程腰侧托持不落台，结尾保留完整正面稳定展示。';
  return '【红布揭幕动作锁定】第0秒摆件已在台面稳定站立，正面主图被真实不透明红布盖住，可以看到布面形成的产品轮廓；不是开场无遮挡展示后再盖布。按所选总时长划分开场遮盖、手抓上角向上及侧方揭布、完整展示三个连续阶段。只移动布料，主体与固定支架位置和倾角不变。红布由手持续抓持，有自然褶皱、重力和连续轨迹，揭开后仍被手拿在主体侧外，不能凭空消失、淡出或透明化。布与主体真实接触，不穿过产品、不挂住支架、不带倒摆件；布移开时露出的是原本存在的同一产品，不是布内新生成或变身。结尾红布不遮挡正面，保留完整产品的展示时间。不同生成版本可重新选择环境、人物服装、台面和光线，同一条视频内保持原位和连续；红布颜色、开场遮盖和揭布展示动作不可替换；一位揭幕者位于台面侧方，露出身体一侧和抓布的手即可，无需露脸。';
}
export const ORNAMENT_PRESENTATION_RULE = '【自然生活展示】只有本条明确要求搬放或交接时人物才触碰摆台；搬放须在腰侧自然托扶，落台站稳后撤手。第41号礼赠须由赠送者先自然走近两三步再在腰侧呈递交接，接收者接稳后赠送者撤手，禁止原地贴身短距互递、无需落台。除第41号外，其余43个方向严禁出现两人互相传递、接力递送或原地来回递摆件的动作。场景陈列方向摆台从首帧站稳在桌柜前侧，人物只在指定后景完成阅读、交谈、归家或待客等自然活动，不上前转动、搬放、挡住产品；第43号讲解允许人物在桌后从两侧示意。不双手持框在胸前静止展示，不抱在身体正中央摆拍，不做肃立持框合影。明确无人镜头不增加人物；第29号侧方揭幕者只移动红布，不触碰摆台。';
export const ORNAMENT_SHOT_CONTINUITY_RULE = '【单镜头动作与收尾】每条视频只保留本框架写明的主要运镜和必要的背景生活活动，不额外添加搬来搬去、原地传递、转向、握手、再次示意或切换场景。开头先交代摆台与环境的固定位置；人物的斟茶、落台、归家、摆餐具等有终点的动作须完成、物体站稳或放稳、手撤开，再启动下一个被框架明确允许的镜头运动。背景聊天或阅读可以持续，但动作轻缓，不抢前景主体。运镜沿一条连续路径平稳起停、视线与对焦自然衔接，末尾给清晰产品至少约一秒稳定展示；短时长宁可减少背景动作，也不压缩成半途跳动作、瞬移或突然切特写。产品从开场到结束是同一件，下边框与台面接触位置连续，正面及前侧视角始终只见干净下边框贴台、后撑隐于背后不可见，绝不凭空长出前置支架或底座，背景人物和家具位置前后一致。';
const SCENE_STYLE_START = '【摆台场景与服饰风格】';
const SCENE_STYLE_END = '【/摆台场景与服饰风格】';
function sceneStyleConfigFromPrompt(prompt) {
  const match = String(prompt || '').match(/场景风格配置：([^\n]+)/);
  if (!match) return null;
  try { return JSON.parse(match[1]); } catch { return null; }
}
export function ornamentSceneStyleRules(config, direction) {
  const style = config?.style;
  if (!style?.label || !style?.direction) return '';
  const isEmptyScene = Number(direction) > 0 && ornamentPromptFramework(direction).castType === 'none';
  // 无人方向只提取装修、光线和陈设；原风格资料里可能顺带含服装建议。
  const displayStyle = isEmptyScene ? { ...style, direction: ornamentEnvironmentDirection(style.direction), wardrobe: [] } : style;
  const displayConfig = isEmptyScene ? { ...config, style: displayStyle, character: '' } : config;
  const wardrobe = Array.isArray(displayStyle.wardrobe) ? displayStyle.wardrobe : [];
  const index = Math.max(0, Number(direction) - 1 + (Number(config.variationIndex) || 0));
  const color = wardrobe.length ? wardrobe[index % wardrobe.length] : '';
  if (isEmptyScene) return `${SCENE_STYLE_START}\n场景风格配置：${JSON.stringify(displayConfig)}\n本条采用「${style.label}」。场景的家具、墙面、织物、配色和光线体现：${displayStyle.direction}\n书房、茶室等名称只表示功能区域；按所选风格布置真实环境，产品仍以参考图为准。${config.scene ? `用户场景偏好：${config.scene}；在本方向指定台面落实。` : ''}\n风格仅改变环境和摄影氛围，不改变产品边框、背面、固定支撑、尺寸或正面图案。\n${SCENE_STYLE_END}`;
  return `${SCENE_STYLE_START}\n场景风格配置：${JSON.stringify(displayConfig)}\n本条采用「${style.label}」。环境和服饰必须实际体现：${displayStyle.direction}\n框架只固定动作顺序、物体接触关系和景别；其中书房、茶室、办公区等名称表示功能区域，不锁定中式装修、实木家具、旗袍或盘扣衣。将墙面、家具造型、陈设、织物、配色与光线统一设计为本次所选风格，不能只在标题写风格名称而沿用上一种环境。有人物时服装的款式、面料和搭配也采用同一风格${color ? `，本条服装建议主色为${color}` : ''}；无人镜头不为展示服装增加人物。${config.scene ? `用户本次场景偏好：${config.scene}；保留动作所需的台面和空间，在该场景内落实所选装修风格。` : ''}${config.character ? `用户本次人物偏好：${config.character}；人物偏好只能在本方向指定的人数和身份关系内落实，未指定的服装细节按所选风格补全。` : ''}\n产品档案中的题材、红底或书法气质只决定产品图案，不能据此把所有环境和服装改成新中式。风格只改变环境、人物服饰和摄影氛围，不改变本款的边框、背面、固定支撑、真实尺寸及正面图案。${ORNAMENT_RED_CLOTH_DIRECTIONS.has(Number(direction)) ? '本条红布揭幕仍使用原来的不透明红布和连续揭布动作。' : '本条不增加红布揭幕或其他框架的动作。'}\n${SCENE_STYLE_END}`;
}
function ornamentEnvironmentDirection(direction) {
  return String(direction || '').split(/(?<=[。；])/).filter(sentence => !/(?:人物|服装|着装|穿搭|衣着)/.test(sentence)).join('').replace(/生活动作/g, '生活陈设');
}
export function ornamentScaleRules(profile) {
  const { widthCm, heightCm } = normalizeOrnamentSize(profile);
  const percent = (value, reference) => Number((value / reference * 100).toFixed(1));
  const standardSize = widthCm === 20 && heightCm === 20;
  return `【摆台与人物真实比例】先建立正常体型成年人、正常大小的双手和桌柜，再放入外框宽${widthCm}厘米、高${heightCm}厘米的小型桌面摆台。尺度参照取正常成人肩宽约40厘米、全身高约165厘米：同距离、正面且没有透视缩短时，摆台宽约为肩宽的${percent(widthCm, 40)}%，摆台高约为全身高的${percent(heightCm, 165)}%。这些是同景深的实物尺度参照，不是视频画面占比，不要求人物恰好为该身高或肩宽。${standardSize ? '本款20×20厘米：宽约半个成人肩宽，高约成人身高的八分之一；一条20厘米外框边长大致接近一只成人从手腕到中指尖的完整手长，不是一整段上半身的高度。' : '自定义尺寸按本次输入同比例呈现，不套用20×20厘米款的手长或半肩宽关系。'}\n人物搬运时摆台贴近身体腰侧，不前伸到镜头前，不靠近镜头制造近大远小；人物、双手与摆台应处于相近景深，采用自然标准透视，避免超广角夸大前景。双手只是轻扶底边和侧边，${widthCm <= 20 ? '不能把这款小摆台做成与双肩同宽的大画框。' : '框体宽度严格依照本次厘米尺寸，不按双手张开的距离猜测尺寸。'}托扶、落台、撤手全过程保持同一件产品的实体大小，放到桌柜上后不能突然变大或缩小；桌柜也不缩小来迎合摆台。\n人物全景与生活全景中允许产品自然较小，靠清楚的轮廓、正面朝向、合理光线与背景区分提高辨识度，不靠增大产品。人物中景也保持相同实物比例。无人整体展示和局部特写可以通过摄影机取景让产品或局部占画面较多，产品仍是相同厘米尺寸；整件、手指、框边与台面之间的比例不能变化。人物推进特写方向仅在开场要求人物与摆台同景深，随后摄影机靠近，人物可自然退出构图；不能通过放大实物保证开场小字可读。实际厘米尺寸和同景深比例优先于正文、旧方案中的产品画面占比建议。【/摆台与人物真实比例】`;
}
export function ornamentCommonPhysicalRules(profile) {
  const p = normalizeOrnamentProfile(profile);
  return `${ORNAMENT_MARKER}\n产品档案：${JSON.stringify(p)}\n${ORNAMENT_STRUCTURE_RULE}\n${ornamentSizeRule(p)}\n${ornamentScaleRules(p)}\n${ORNAMENT_PRESENTATION_RULE}\n${ORNAMENT_SHOT_CONTINUITY_RULE}\n主体与本款支撑保持固定连接。落台后确认整件站稳再撤手。正面、背面和侧沿分别以本款对应参考图为准，已分析的档案用于描述可见细节。未知真实尺寸不猜厘米数。不复制参考图的手、背景或字幕。产品不是墙贴、卷轴或独立装饰盘，不上墙、不揭膜、不卷展、不装配托架。图案和题字静止附着在产品上，不活化、不改字。摄影机运动不改变产品实体尺寸，结尾产品仍为视觉焦点。`;
}
function ornamentIdeasPhysicalRules(profile) {
  const p = normalizeOrnamentProfile(profile);
  const structure = ORNAMENT_STRUCTURE_RULE
    .replace('搬放或转向时整件同步移动，站稳后才撤手。', '仅在指定方向需要搬放时整件同步移动，其余方向从首帧稳立不动。')
    .replace('支撑件仅位于产品背面并向后撑地', '支撑件仅位于产品背面，手持时与面板同步移动，落稳后向后撑地')
    .replace('正面下边框直接贴合台面站立', '陈列或落稳后正面下边框直接贴合台面站立，手持交接时由人物托扶');
  return `${ORNAMENT_MARKER}\n产品档案：${JSON.stringify(p)}\n${structure}\n${ornamentSizeRule(p)}\n每条方向分别确定可见人数及摆台是否移动：01/02/18/20单人落台、09/10/31落台后正面缓推、05/16/41双人登门交接、25/29/32红布揭幕、11轻扶微调摆正、34指尖轻划质感特写；其余静态方向产品从首帧到结束固定在台面。无人方向不添加人物、手或摆台搬运动作。桌柜、书架、茶几等固定陈设在同一条视频内保持原位；推拉摇移、环视或特写由摄影机完成，前景揭示来自机位变化，不让桌柜或摆台自行运动。`;
}
function ornamentMotionMode(framework) {
  const n = framework.directionNumber;
  if (ORNAMENT_PLACEMENT_DIRECTIONS.has(n)) return 'placement';
  if (ORNAMENT_PLACEMENT_PUSH_DIRECTIONS.has(n)) return 'placement-push';
  if (ORNAMENT_HANDOFF_DIRECTIONS.has(n)) return 'handoff';
  if (ORNAMENT_CARRY_REVEAL_DIRECTIONS.has(n)) return 'carry-reveal';
  if (ORNAMENT_HANDOFF_REVEAL_DIRECTIONS.has(n)) return 'handoff-reveal';
  if (n === ORNAMENT_RED_CLOTH_DIRECTION) return 'reveal';
  if (ORNAMENT_ADJUST_DIRECTIONS.has(n)) return 'adjust';
  if (ORNAMENT_TOUCH_DETAIL_DIRECTIONS.has(n)) return 'touch-detail';
  if (n === 43) return 'lecture';
  return 'display';
}
function isPlacementLikeMode(mode) {
  return mode === 'placement' || mode === 'placement-push' || mode === 'carry-reveal';
}
function isHandoffLikeMode(mode) {
  return mode === 'handoff' || mode === 'handoff-reveal';
}
function isMovingProductMode(mode) {
  return isPlacementLikeMode(mode) || isHandoffLikeMode(mode);
}
function ornamentDirectionScaleRules(profile, framework) {
  const { widthCm, heightCm } = normalizeOrnamentSize(profile);
  const mode = ornamentMotionMode(framework);
  if (framework.castType === 'none') return `【摆台与场景真实比例】外框宽${widthCm}厘米、高${heightCm}厘米，台面、书册和家具均为真实正常尺寸。摆台在空间全景中允许自然较小，近景只改变机位取景，不放大实物、缩小家具或改变框体与台面的比例。产品始终为同一厘米尺寸。【/摆台与场景真实比例】`;
  if (!isMovingProductMode(mode)) return `【摆台与人物真实比例】外框宽${widthCm}厘米、高${heightCm}厘米，与正常成人、正常桌柜保持真实同景深比例。画面全景中产品可自然较小，近景通过摄影机取景实现，不改变摆台实体尺寸或缩小人物、家具；摆台在台面的位置从首帧至收尾不变。【/摆台与人物真实比例】`;
  return isHandoffLikeMode(mode)
    ? ornamentScaleRules(profile).replace('托扶、落台、撤手全过程保持同一件产品的实体大小，放到桌柜上后不能突然变大或缩小；桌柜也不缩小来迎合摆台。', '交接及撤手全过程保持同一件产品的实体大小，不改变人物、双手或背景家具的尺度。')
    : ornamentScaleRules(profile);
}
function ornamentDirectionPresentationRule(framework) {
  const mode = ornamentMotionMode(framework);
  const fixedCamera = ORNAMENT_FIXED_CAMERA_DIRECTIONS.has(framework.directionNumber);
  if (framework.castType === 'none') {
    if (framework.directionNumber === 44) return '【本方向摆台动作】首帧摆台已稳立在指定台面，直到结尾与台面的接触位置、倾角和朝向保持不变；摄影机固定在原位，画面变化仅来自框架规定的连续对焦变化，摆台绝不自行移动或转动。全片每镜均为空场景。';
    if (fixedCamera) return '【本方向摆台动作】首帧摆台已稳立在指定台面，直到结尾与台面的接触位置、倾角和朝向保持不变；摄影机固定在原位不运镜，摆台绝不自行移动或转动。全片每镜均为空场景。';
    return '【本方向摆台动作】首帧摆台已稳立在指定台面，直到结尾与台面的接触位置、倾角和朝向保持不变；视角变化仅来自框架规定的摄影机移动，摆台绝不自行移动或转动。全片每镜均为空场景。';
  }
  if (mode === 'placement') return '【本方向摆台动作】仅一位人物从腰侧托扶同一件完整摆台，放到指定柜面并立稳，随后双手撤离；摆台只在双手持续托扶时随手移动，落稳撤手后接触点、倾角与朝向完全固定，绝不自行滑动或转向。摄影机保持固定中景。';
  if (mode === 'placement-push') return '【本方向摆台动作】仅一位人物从腰侧托扶同一件完整摆台，一次轻放到指定台面并立稳，随后双手彻底撤离并微退；等落台与撤手完全结束后，摄影机才沿正面中轴缓慢直线前推至清晰正面；摆台落稳后接触点、倾角与朝向完全固定，绝不自行滑动或转向。';
  if (mode === 'handoff') return '【本方向摆台动作】仅赠送者先迈步走近接收者两三步，再在腰侧将完整摆台呈递给接收者；接收者接稳后赠送者撤手。只进行这一次交接，禁止原地贴身互递，不追加落台或重复传递。摄影机保持固定中景。';
  if (mode === 'carry-reveal') return '【本方向摆台动作】仅一位人物从腰侧托持盖有不透明红布的整件摆台，先一次轻放到边柜并立稳，随后撤开一手、另一手抓红布上角向上及侧方连续揭开并拿在侧外；落稳后摆台原位不动。摄影机保持固定中景。';
  if (mode === 'handoff-reveal') return '【本方向摆台动作】来客腰侧托持盖有不透明红布的整件摆台先走近主人两三步停步，由主人手抓红布上角向上及侧方连续揭开并拿在侧外，露出一直位于布下的完整正面摆台；全程腰侧托持不落台。摄影机保持固定中景。';
  if (mode === 'reveal') return '【本方向摆台动作】摆台首帧已稳立在台面；一位揭幕者只抓住并移走覆盖正面的红布，产品主体、下边框与背后固定支撑全程保持原位不动。';
  if (mode === 'adjust') return '【本方向摆台动作】摆台首帧已立稳在台面；人物站在侧方双手轻扶左右外框，贴着台面小幅微调摆正约5度（底边不离台、不翻转），随后撤手微笑欣赏；撤手后摆台位置与朝向完全固定。摄影机保持固定中景。';
  if (mode === 'touch-detail') return '【本方向摆台动作】摆台首帧已原位站稳在台面，仅一只干净纤细的手入镜，指尖轻轻贴近并缓慢轻划正面主图与文字表面展示做工，随后收向侧外；摆台全程原位不动，仅摄影机做极慢正面微移。';
  if (mode === 'lecture') return '【本方向摆台动作】摆台首帧已稳立在台面；一位讲解者仅在产品左右两侧空处摊掌示意后收手，不触碰或遮挡产品，摄影机保持固定机位，摆台位置与朝向全程不变。';
  return fixedCamera
    ? '【本方向摆台动作】摆台首帧已稳立在指定台面，直到结尾不移动、不转向；框架指定人物只在背景完成自己的生活动作，不触碰产品。摄影机保持固定机位，摆台全程静止。'
    : '【本方向摆台动作】摆台首帧已稳立在指定台面，直到结尾不移动、不转向；框架指定人物只在背景完成自己的生活动作，不触碰产品。仅由摄影机按本方向路径移动，摆台保持静止。';
}
function ornamentDirectionWorldRule(framework) {
  const mode = ornamentMotionMode(framework);
  const n = framework.directionNumber;
  const fixedCamera = ORNAMENT_FIXED_CAMERA_DIRECTIONS.has(n);
  const allowed = mode === 'placement' ? `仅第${String(n).padStart(2, '0')}号由指定单人托扶摆台并一次落台。`
    : mode === 'placement-push' ? `仅第${String(n).padStart(2, '0')}号由指定单人托扶摆台一次落台并撤手，随后摄影机正面缓推。`
    : mode === 'handoff' ? `仅第${String(n).padStart(2, '0')}号由指定两人完成一次走近腰侧手持交接。`
    : mode === 'carry-reveal' ? `仅第${String(n).padStart(2, '0')}号由指定单人托持盖红布摆台一次落台立稳，再手揭红布。`
    : mode === 'handoff-reveal' ? `仅第${String(n).padStart(2, '0')}号由来客托持盖红布摆台走近停步，再由主人手揭红布。`
    : mode === 'reveal' ? '仅第29号由揭幕者移动红布，摆台仍固定在台面。'
    : mode === 'adjust' ? `仅第${String(n).padStart(2, '0')}号由指定单人轻扶外框贴台小幅摆正后撤手。`
    : mode === 'touch-detail' ? `仅第${String(n).padStart(2, '0')}号允许一只手指尖轻划表面展示质感，摆台原位不动。`
    : framework.castType === 'none' ? (n === 44 ? '全程无人操作物件；机位固定，画面变化只来自本方向规定的连续对焦变化。' : fixedCamera ? '全程无人操作物件；机位固定，画面保持静态。' : '全程无人操作物件；画面变化只来自本方向规定的摄影机位移。') : '只有框架写明的人物可以在指定后景完成生活动作；杯子、餐具、书页等小物件仅在人物明确操作时改变位置。';
  const productPosition = isPlacementLikeMode(mode) ? '摆台只在双手托扶时移动，落稳撤手后与柜面接触位置、倾角和朝向保持不变。'
    : isHandoffLikeMode(mode) ? '摆台仅随交接者双手移动，不凭空改变位置。'
    : mode === 'adjust' ? '摆台仅在双手轻扶外框时贴台微调约5度，撤手后接触位置、倾角与朝向完全固定。'
    : '摆台与承托台面的接触位置、倾角和朝向从首帧到结束保持不变。';
  const cameraMotion = fixedCamera
    ? '本方向机位固定，不靠推拉摇移制造动态；不能让桌柜、摆台或背景自行移动、旋转或变形。严禁在环境保持连续时让摆台原地溶解、淡入淡出或凭空翻面。'
    : ORNAMENT_SIDE_OR_BACK_DIRECTIONS.has(n)
      ? '运镜时仅由摄影机沿框架指定路径移动，物件在画面中的位置变化只由机位和透视造成，不能让桌柜、摆台或背景自行移动、旋转或变形来代替摄影机运动。严禁在环境保持连续时让摆台原地溶解、淡入淡出或凭空翻面。'
      : '运镜时仅由摄影机在摆台正前方视域内沿框架指定路径平稳移动，不绕行至侧后方或背面；物件在画面中的位置变化只由机位和透视造成，不能让桌柜、摆台或背景自行移动、旋转或变形来代替摄影机运动。严禁在环境保持连续时让摆台原地溶解、淡入淡出或凭空翻面。';
  return `【场景物理连续性】承托摆台的桌柜与台面、书架、墙面及其余固定陈设在同一空间内从首帧到结束保持位置、尺度和相互距离不变，跨镜头仍是同一布局。${productPosition}${allowed}${cameraMotion}`;
}
function ornamentDirectionShotRule(framework) {
  const mode = ornamentMotionMode(framework);
  if (framework.castType === 'none') return '按固定动作框架指定的机位、取景和连续路径展示。固定机位方向全程不运镜；其余方向只做指定的一次摄影机运动或对焦变化。摆台始终原位站稳，正面或指定细节清晰，收尾稳定停留；不追加第二场景。';
  if (mode === 'placement') return '中景交代真实生活空间、人物与完整摆台；人物与产品处于相近景深，完成一次腰侧托扶、落台立稳与撤手，固定机位不推近、不切特写，动作完整结束后留出稳定展示时间。';
  if (mode === 'placement-push') return '开场中景同时交代人物、台面与完整摆台；先完成一次腰侧托扶、轻放立稳与双手撤离，待人物动作彻底完成后，摄影机才沿正面中轴缓慢直线前推至清晰完整正面并稳定停留约一秒；全程一镜到底、不跳切、不侧绕。';
  if (mode === 'handoff') return '赠送者先从侧方自然走近两三步再完成腰侧礼赠交接，形成合理动线，禁止两人贴身原地短距互递；整件及背后固定支撑同步移动，接收者接稳后赠送者撤手，不追加落台；正面无外露支架，固定中景一镜到底，保持真实人物与摆台比例。';
  if (mode === 'carry-reveal') return '中景记录人物腰侧托持盖红布摆台一次轻放立稳，随后单手抓红布上角向上及侧方连续揭开并拿在侧外；固定机位一镜到底，红布不凭空消失，落稳后摆台原位不动，末尾留出完整正面展示。';
  if (mode === 'handoff-reveal') return '中景记录来客腰侧托持盖红布摆台走近主人两三步停步，再由主人手抓红布上角向上及侧方连续揭开并拿在侧外；固定机位一镜到底，禁止原地短距互递，不追加落台，保持真实人物与摆台比例。';
  if (mode === 'adjust') return '中景交代台面与完整摆台，人物站在侧方轻扶左右外框贴台小幅摆正后撤手欣赏；摆台底边不离台、不翻转，固定机位一镜到底，撤手后留出稳定展示时间。';
  if (mode === 'touch-detail') return '极近景特写对准摆台正面主图与文字区域，仅一只干净纤细的手入镜指尖轻划表面展示做工，随后收向侧外；摄影机仅极慢正面微移，不拉成全景，摆台原位不动，保持平面印刷属性。';
  if (mode !== 'display') return framework.shotRule;
  return framework.shotRule.replace('有人搬放时人与产品处于相近景深，只有本条指定的第2号允许碰摆台。', '背景人物不触碰摆台。');
}
function ornamentDirectionPhysicalRules(profile, framework) {
  if (!framework.castType) return ornamentCommonPhysicalRules(profile);
  const p = normalizeOrnamentProfile(profile);
  const mode = ornamentMotionMode(framework);
  const fixedCamera = ORNAMENT_FIXED_CAMERA_DIRECTIONS.has(framework.directionNumber);
  let structure = ORNAMENT_STRUCTURE_RULE.replace('主体与支撑结构保持固定连接，搬放或转向时整件同步移动，站稳后才撤手。', isPlacementLikeMode(mode)
    ? '主体与支撑结构始终固定连接，仅人物双手托扶落台时整件同步移动，站稳后才撤手，撤手后位置、倾角与朝向完全固定。'
    : isHandoffLikeMode(mode)
      ? '主体与支撑结构始终固定连接，赠送者向接收者腰侧托扶交接或持稳揭布时整件同步移动，接收者接稳后赠送者撤手。'
      : mode === 'adjust'
        ? '主体与支撑结构始终固定连接，仅人物轻扶外框贴台做极小幅摆正时同步微调，撤手后位置、倾角与朝向完全固定。'
        : '主体与支撑结构始终固定连接，摆台在首帧已站稳，直到结束位置、倾角和朝向保持不变。');
  if (isPlacementLikeMode(mode) || isHandoffLikeMode(mode)) structure = structure
    .replace('支撑件仅位于产品背面并向后撑地', isPlacementLikeMode(mode) ? '支撑件仅位于产品背面，手持时与面板同步移动，落稳后向后撑地' : '支撑件仅位于产品背面，交接时随面板同步移动，不要求接触台面')
    .replace('正面下边框直接贴合台面站立', isPlacementLikeMode(mode) ? '手持时下边框由人物在腰侧托扶，落稳后正面下边框直接贴合台面站立' : '交接时下边框由人物双手托扶，整个方向不落台');
  const size = isMovingProductMode(mode) ? ornamentSizeRule(p) : ornamentSizeRule(p).replace('按照真实尺寸呈现摆台与正常成人双手、身体、桌柜的比例，不放大为巨型摆件，不缩小人物或家具。', framework.castType === 'none' ? '按照真实尺寸呈现摆台与正常桌柜的比例，不放大摆台或缩小家具。' : '按照真实尺寸呈现摆台与正常成人及桌柜的比例，不放大摆台或缩小人物、家具。');
  const activity = framework.castType === 'none' ? '稳定的场景光线' : '框架指定的背景活动';
  const continuity = mode === 'placement'
    ? '【单镜头动作与收尾】摄影机保持固定中景，只完成一次腰侧托扶、落台、立稳和撤手，镜头平稳连续，末尾至少一秒展示完整产品；落稳撤手后下边框贴台且接触点与朝向固定、不自行滑动或转向，后撑始终连接且在正面镜头不可见。'
    : mode === 'placement-push'
      ? '【单镜头动作与收尾】先完成一次腰侧托扶、轻放立稳和双手撤离，待人物撤手站定后摄影机才沿正面中轴缓慢直线前推至清晰完整正面，末尾至少一秒稳定停留；落稳撤手后下边框贴台且接触点与朝向固定、不自行滑动或转向，后撑始终连接且在正面镜头不可见。'
    : mode === 'handoff'
      ? '【单镜头动作与收尾】赠送者先走近两三步，再完成一次腰侧交接；接收者接稳整件后赠送者撤手，固定机位连续记录，末尾至少一秒展示完整产品，不追加落台或其他动作。后撑始终固定连接且在正面不可见。'
    : mode === 'carry-reveal'
      ? '【单镜头动作与收尾】摄影机保持固定中景，先完成一次腰侧托持盖红布摆台落台立稳，再单手抓红布上角向上及侧方连续揭开并拿在侧外，末尾至少一秒展示完整正面；红布不消失，落稳后下边框贴台固定不动。'
    : mode === 'handoff-reveal'
      ? '【单镜头动作与收尾】摄影机保持固定中景，来客腰侧托持盖红布摆台走近两三步停步，再由主人手抓红布上角向上及侧方连续揭开并拿在侧外，末尾至少一秒展示完整正面；红布不消失，全程不落台。'
    : mode === 'adjust'
      ? '【单镜头动作与收尾】摄影机保持固定中景，人物仅在侧方轻扶外框贴台小幅摆正后撤手，末尾至少一秒展示完整正面；摆台底边不离台、不翻转，撤手后位置与朝向完全固定。'
    : mode === 'touch-detail'
      ? '【单镜头动作与收尾】极近景仅一只手入镜指尖轻划正面表面展示质感后收向侧外，摄影机极慢正面微移，末尾至少一秒稳定展示清晰局部；摆台全程原位固定不动。'
      : framework.directionNumber === 44
        ? '【单镜头动作与收尾】摄影机全程固定在原位，只执行本框架规定的连续对焦变化，末尾清晰展示产品至少约一秒；摆台从首帧到结束为同一件，与台面的接触位置、倾角和朝向完全固定，绝不自行移动或转动，正面或前侧拍摄时后撑隐于背后，不凭空添加前置支架或底座。'
        : fixedCamera
          ? `【单镜头动作与收尾】摄影机全程固定在原位，不推拉、不横移、不环绕，画面只保留${activity}，末尾清晰展示产品至少约一秒；摆台从首帧到结束为同一件，与台面的接触位置、倾角和朝向完全固定，绝不自行移动或转动，正面或前侧拍摄时后撑隐于背后，不凭空添加前置支架或底座。`
          : `【单镜头动作与收尾】画面只执行本框架指定的摄影机运动及${activity}，按连续路径平稳起停、对焦自然，末尾清晰展示产品至少约一秒；摆台从首帧到结束为同一件，与台面的接触位置、倾角和朝向完全固定，绝不自行移动或转动，正面或前侧拍摄时后撑隐于背后，不凭空添加前置支架或底座。`;
  const sizeEnding = fixedCamera ? '全片保持产品实体尺寸不变，结尾产品仍为视觉焦点。' : '摄影机运动不改变产品实体尺寸，结尾产品仍为视觉焦点。';
  const sameObjectRule = (isMovingProductMode(mode) || ORNAMENT_SIDE_OR_BACK_DIRECTIONS.has(framework.directionNumber))
    ? ORNAMENT_SAME_OBJECT_RULE
    : ORNAMENT_SAME_OBJECT_RULE.replace(
      '仅当本方向机位实际拍到侧沿或侧后时，从同一外框连续露出图2中实际可见的背板、固定座和支撑形状，不添加另一块独立面板；不为交代图2而强行安排背面镜头。',
      '本方向全程仅从正前方拍摄，只呈现图1正面，不绕至背面或侧后方展示图2，也不添加另一块独立面板；若边缘轻微露侧仅沿同一外框自然衔接图2实拍结构。'
    );
  return `${ORNAMENT_MARKER}\n${ornamentDirectionPresentationRule(framework)}\n${ornamentDirectionWorldRule(framework)}\n【唯一产品实体】全片只有一件完整摆台，正面图案、背板和固定后撑属于这同一件产品；按本方向指定机位拍摄。\n产品档案：${JSON.stringify(p)}\n${structure}\n${sameObjectRule}\n${size}\n${ornamentDirectionScaleRules(p, framework)}\n${continuity}\n主体与本款支撑保持固定连接。正面、背面和侧沿分别以本款对应实拍照片及已分析档案可确认的细节为准，未知材质、厚度及尺寸不编造。不复制参考图的背景或字幕。产品不是墙贴、卷轴或独立装饰盘，不上墙、不揭膜、不卷展、不装配托架。图案和题字静止附着在产品上，不活化、不改字。${sizeEnding}`;
}
export function ornamentPhysicalRules(profile, direction) {
  const f = ornamentPromptFramework(direction);
  const castRule = f.castType ? `\n【本方向可见人数】${{ none: '无人', single: '仅一人', multi: '多人，按固定动作框架指定的人数及家庭关系' }[f.castType]}；不因旧方案或用户通用偏好增加围观者。` : '';
  const shotRule = ornamentDirectionShotRule(f);
  return `${ornamentDirectionPhysicalRules(profile, f)}\n框架方向：${f.directionNumber}\n固定动作框架：${f.action}${castRule}${shotRule ? `\n【景别与构图要求】${shotRule}` : ''}${ORNAMENT_RED_CLOTH_DIRECTIONS.has(f.directionNumber) ? `\n${ornamentRedClothRule(f.directionNumber)}` : ''}`;
}
function ornamentCrossShotCastRule(framework) {
  if (!framework.castType) return '';
  const prefix = '【跨镜头人数锁定】即使视频模型自行切出多个镜头，这条约束也适用于开头、中间和结尾的每一个镜头，不能只在最后一镜执行。';
  if (framework.castType === 'none') return `${prefix}每一镜均为0名真实人物，不出现路人、手、背影、剪影或镜面中的人；只拍框架规定的原位摆台与环境，不因切镜补拍人物。产品原图中已有的图案不属于新增人物。`;
  if (framework.castType === 'single') return `${prefix}全片只允许框架指定的同一位人物，外貌和服装前后一致；允许产品独立特写暂时拍不到此人，但不得出现第二人、路人或复制出的另一个人。`;
  const count = ORNAMENT_TWO_PERSON_DIRECTIONS.has(framework.directionNumber) ? 2 : 3;
  return `${prefix}全片人物总数严格为${count}位，仅限固定动作框架指定的这些身份与家庭关系；不同镜头可只拍到其中一部分人或仅拍产品，但不可增加第${count + 1}人、换人或复制人物，外貌服装跨镜头一致。`;
}
export function inspectOrnamentPromptIssues(prompt, direction = 0) {
  const text = String(prompt || ''); const issues = [];
  // 只检查肯定动作句，避免把物理锁定中的否定约束当成动作。
  const creativeBody = text.includes('【摆件创意正文】') ? text.split('【摆件创意正文】').at(-1) : text;
  for (const rawSentence of creativeBody.split(/[。；;，,\n]/).filter(s => !/(禁止|不得|不能|不允许|严禁|不拆|不取|不揭|不上|不卷|不装|不活|不复制|不抓|不变成活|不是|不变成|不生成|不编造)/.test(s))) {
    // 视频画布与摄影器材不属于摆件本体，不能按产品材质/支架误判。
    const sentence = rawSentence.replace(/(?:并不是|并非|没有|无)(?:真实浮雕|立体佛像|立体雕塑)/g, '平面图案').replace(/(?:视频|输出|成片)画布(?:比例)?|画布(?:比例|尺寸|宽高比)/g, '').replace(/(?:摄影机|摄像机|相机)(?:固定在|放在|置于|使用|采用|的)?三脚架|三脚架(?:上的|上的?摄影机|上的?相机|固定机位)/g, '摄影器材');
    if (/(取下|拆下|拆卸|分离|分开|拔出).{0,18}(主体|盘面|摆台|支架|托架)|(?:主体|盘面|支架).{0,18}(取下|拆下|拆卸|分离|分开)|(?:插入|装入|安装).{0,12}(支架|托架)/.test(sentence)) issues.push('不得拆分或装配固定一体摆台与支架');
    if (/(盘面|圆盘|装饰盘).{0,12}(放回|放到|放在|装到).{0,8}(支架|托架)/.test(sentence)) issues.push('不得将独立盘面放到托架上');
    if (/(揭膜|背胶|贴墙|卷轴展开|木条压杆|挂绳|挂钩)/.test(sentence)) issues.push('摆件混入挂画或贴画动作');
    const paperMaterial = '(?:宣纸|绢布|画布|PVC柔性(?:薄膜|膜)?)';
    const productSurface = '(?:摆台|摆件|产品|主体|正面|面板|覆层)';
    // 只拦截“产品采用宣纸”等材质归属，不拦截书桌上的宣纸、服装绢布等道具。
    const wrongSurfaceMaterial = new RegExp(`${productSurface}(?:的)?(?:材质|材料|表面)?(?:为|是|采用|使用|覆盖|覆有|由|用|以|制作成|制成|做成|贴上|裱上|：|:)\\s*(?:一层|一张|柔性|印刷)?${paperMaterial}`).test(sentence)
      || new RegExp(`${paperMaterial}(?:材质|制成|制作|做成|印刷)?(?:的)?${productSurface}`).test(sentence);
    if (wrongSurfaceMaterial || /(真实浮雕|立体雕塑|立体佛像|树脂摆件|陶瓷摆件|独立底座|三脚架|双脚托架|圆形框体|圆角边框|压条|挂轴|轴头|揭背膜|安装上墙)/.test(sentence)) issues.push('摆台混入错误结构、材质或立体主体');
    if (/(正面|表面|覆层)(?:材质)?(?:为|是|覆盖|采用|使用|由|：|:)\s*(玻璃|亚克力|树脂)/.test(sentence)) issues.push('正面覆层材质尚未确认，不得编造');
    if (/(拔出|折叠|伸缩|收起|展开|打开|拆卸).{0,10}(后撑杆|支撑杆)|(?:后撑杆|支撑杆).{0,10}(拔出|折叠|伸缩|收起|展开|打开|拆卸)/.test(sentence)) issues.push('后撑杆须保持连接和使用角度');
    if (/(马|花|图案).{0,12}(奔跑|飞出|活过来|变成活)/.test(sentence)) issues.push('产品图案不能活化');
  }
  const resolvedDirection = Number(direction) || Number(text.match(/框架方向：(\d+)/)?.[1]);
  if (ORNAMENT_RED_CLOTH_DIRECTIONS.has(resolvedDirection)) {
    const body = text.includes('【摆件创意正文】') ? text.split('【摆件创意正文】').at(-1) : text;
    const hasRedClothCover = /(开场|初始|第\s*0\s*秒|开始|首帧|0\s*(?:[-–—~～]|至)\s*\d+(?:\.\d+)?\s*秒).{0,55}(?:红布.{0,35}(?:遮|盖|覆)|(?:遮|盖|覆).{0,18}红布)/s.test(body);
    if (!hasRedClothCover) issues.push('红布揭幕方向必须开场用红布遮盖摆台');
    if (!/手/.test(body) || !/(揭开|掀开|提起|拿开|移开|拉开|揭布)/.test(body)) issues.push('红布揭幕方向必须有手揭开红布的连续动作');
    for (const clause of body.split(/[。；;，,\n]/).filter(s => !/(禁止|不得|不能|不允许|严禁|不消失|不淡出|不变透明|不溶解)/.test(s))) {
      if (/红布.{0,12}(消失|淡出|透明化|变透明|溶解)/.test(clause)) issues.push('红布必须由手真实拿开，不得消失或透明化');
    }
  }
  return [...new Set(issues)];
}
// 提交付费视频前拦截正文中与人物/产品动作方向正面冲突的肯定句；不检查共用产品档案。
export function inspectOrnamentMotionIssues(prompt, direction) {
  const framework = ornamentPromptFramework(direction);
  const mode = ornamentMotionMode(framework);
  const body = String(prompt || '').split('【摆件创意正文】').at(-1)
    .replace(/^【跨镜头人数锁定】[^\n]*$/gm, '');
  const affirmative = body.split(/[，。；;\n]/).map(part => part.trim()).filter(part => part && !/(?:不|无|未|别|禁止|严禁|避免|保持静止|保持原位|原位不动)/.test(part));
  if (affirmative.some(part => /(?:两件|两个|两块|第二件|另一件).{0,12}(?:摆台|摆件|产品|面板|背板)|(?:摆台|摆件|产品).{0,12}(?:两件|两个|背靠背)/.test(part))) {
    return ['创意正文把同一件摆台写成多个实体，请重新生成完整提示词'];
  }
  if (isHandoffLikeMode(mode) && affirmative.some(part => /(?:摆台|摆件|产品).{0,20}(?:落台|放到|放上|放在).{0,12}(?:桌|柜|台面|茶几)|(?:将|把).{0,10}(?:摆台|摆件|产品).{0,12}(?:放到|放上|放在)|(?:交接后|接稳后).{0,16}落台/.test(part))) {
    return [`第${String(framework.directionNumber).padStart(2, '0')}号只在人物腰侧交接或托持揭幕，不安排落台或放到桌柜，请重新生成完整提示词`];
  }
  if (!isMovingProductMode(mode) && !ORNAMENT_SIDE_OR_BACK_DIRECTIONS.has(framework.directionNumber) && affirmative.some(part => /(?:展示|拍到|切到|转到|绕到|露出|看到).{0,12}(?:背面|背板|后撑|背后支架)|(?:背面|背板|后撑).{0,12}(?:入镜|可见|展示|露出)/.test(part))) {
    return ['本方向不安排背面或后撑镜头，创意正文却要求其入镜，请重新生成完整提示词'];
  }
  const product = '(?:摆台|摆件|产品|整件|框体|面板)';
  const productMotion = '(?:滑动|漂移|位移|移动|转动|旋转|转向|翻转|飞起|升起)';
  if (affirmative.some(part => new RegExp(`${product}.{0,16}(?:自己|自行|无人操作).{0,12}${productMotion}`).test(part))) {
    return ['摆台不能在无人操作时自行运动，请保持原位并由指定人物或摄影机完成动作'];
  }
  if (affirmative.some(part => new RegExp(`${product}.{0,16}(?:溶解|淡入淡出|翻面|变回正面|切回正面)`).test(part))) {
    return ['摆台不能在画面中原地溶解、淡入淡出或凭空翻面，请保持真实物理实体连续后重新生成完整提示词'];
  }
  const furniture = '(?:桌子|桌面|桌柜|台面|茶几|边柜|餐桌|柜子|书架|沙发|展台|背景墙)';
  const autonomousFurniture = new RegExp(`${furniture}.{0,12}(?:自己|自行|突然|缓缓|整体).{0,12}(?:移动|滑动|旋转|转动|横移|侧移|漂移|飘起|飞起|升起|后退|摇晃|晃动)`);
  const directionalFurniture = new RegExp(`${furniture}.{0,8}(?:向左|向右|往左|往右|朝前|向前|往前|向后|往后|左右|缓慢).{0,8}(?:移动|滑动|横移|侧移|漂移|飘起|飞起|旋转|转动)`);
  if (affirmative.some(part => (autonomousFurniture.test(part) || directionalFurniture.test(part)) && (new RegExp(`${furniture}.{0,12}(?:自己|自行)`).test(part) || !/(?:摄影机|摄像机|相机|镜头|机位)/.test(part)))) {
    return ['创意正文要求固定的桌柜或背景自行运动；请改为摄影机按框架路径移动，陈设保持原位后重新生成完整提示词'];
  }
  if (ORNAMENT_FIXED_CAMERA_DIRECTIONS.has(framework.directionNumber) && affirmative.some(part => /(?:摄影机|摄像机|相机|镜头|机位)[^，。；;\n人物背景红布茶杯手]{0,18}(?:推近|缓推|推进|侧移|横移|摇移|环绕|升起|下降|后退|拉远|旋转|移动|小弧|扫拍)/.test(part))) {
    return [framework.directionNumber === 44 ? '本方向机位固定，第44号只允许改变对焦，创意正文却要求运镜，请重新生成完整提示词' : '本方向机位固定，创意正文却要求运镜，请保持固定机位后重新生成完整提示词'];
  }
  if ((isPlacementLikeMode(mode) || mode === 'adjust') && affirmative.some(part => new RegExp(`(?:撤手|松手|手离开|放稳|落稳|站稳|立稳)后.{0,35}${product}.{0,16}${productMotion}|${product}.{0,16}(?:在|于)(?:撤手|松手|放稳|落稳|站稳|立稳)后.{0,16}${productMotion}`).test(part))) {
    return [`第${String(framework.directionNumber).padStart(2, '0')}号摆台落稳并撤手后不能再移动或转向，请重新生成完整提示词`];
  }
  if (isMovingProductMode(mode)) return [];
  if (mode === 'adjust') {
    if (affirmative.some(part => new RegExp(`${product}.{0,18}(?:拿起|捧起|托起|搬起|抬起|举起|递给|交给|交接|翻转)|(?:拿起|捧起|托起|搬起|抬起|举起|递给|交给|交接|翻转).{0,18}${product}`).test(part))) {
      return ['第11号仅允许贴台轻扶外框小幅摆正，不得离台拿起或翻转，请重新生成完整提示词'];
    }
    return [];
  }
  const move = '(?:拿起|捧起|托起|搬起|抬起|举起|移到|移动|放到|放上|递给|交给|交接|转动|转向|旋转)';
  const forward = new RegExp(`${product}.{0,18}${move}`);
  const reverse = new RegExp(`${move}.{0,18}${product}`);
  const cameraSubject = '(?:摄影机|摄像机|相机|镜头|机位|画面|视角|视野|取景|景别)';
  const cameraToProduct = new RegExp(`${cameraSubject}.{0,35}(?:横移|侧移|缓移|斜移|平移|移到|移动|转向|推近|推进|扫过).{0,18}${product}`);
  const cameraAroundProduct = new RegExp(`${cameraSubject}[^，。；;\\n]{0,18}${product}[^，。；;\\n]{0,22}(?:移动|移到|横移|侧移|缓移|斜移|平移|小弧|转向)`);
  const handOrSpinVerb = /(?:拿起|捧起|托起|搬起|抬起|举起|放到|放上|递给|交给|交接|转动|旋转)/;
  const focusOrLightToProduct = new RegExp(`(?:焦点|对焦|焦平面|视线|目光|光线|光影|光斑).{0,35}(?:交给|移到|移动|转向|落到|滑过|掠过).{0,18}${product}`);
  const propNoun = '(?:茶杯|茶盏|茶壶|水杯|咖啡杯|餐具|碗筷|盘子|果盘|托盘|花瓶|书本|书籍|文件夹|资料夹|纸张|笔记本|钥匙|遥控器|抱枕|纸巾|水果|点心|红布|盖布|花枝|绿植)';
  // Only remove explicit framing changes, background prop handling, or non-product gaze/light shifts; never exempt physical movement of the product itself.
  const normalizeSafeClauses = part => part
    .replace(/(?:画面|取景|景别|视角)(?:由|从)(?:摆台|摆件|产品|整件|框体|面板)(?:正面|整体|全貌|全景|中景|近景|局部|主图){0,3}(?:转向|移到|移动到)(?:边框|正面|主图|局部|整体|纹理|题字|落款|转角){0,3}(?:特写|近景|中景|全景)/g, '取景变化')
    .replace(new RegExp(`(?:将|把)(?:一只|一杯|一本|一叠|一盘|一束|那只|这只)?${propNoun}[^，。；;\\n]{0,10}(?:拿起|捧起|托起|搬起|抬起|举起|移到|移动|放到|放上|递给|交给|转动)`, 'g'), '小物件动作')
    .replace(new RegExp(`(?:拿起|捧起|托起|搬起|抬起|举起|移到|移动|放到|放上|递给|交给|转动)(?:一只|一杯|一本|一叠|一盘|一束|那只|这只)?${propNoun}`, 'g'), '小物件动作')
    .replace(/(?:人物|女主人|男主人|客户|客人|女孩|男孩|父亲|母亲|接待者|讲解者|背影|视线|目光)[^，。；;\n]{0,6}转向(?:窗边|窗外|门口|一侧|另一侧|室内|桌旁|书架|茶席|远处)/g, '人物朝向变化');
  if (mode === 'touch-detail') {
    const fingerMoveOnly = /(?:手指|指尖|指腹|单手|一只手|手部|手)[^，。；;\n]{0,24}(?:移到|移至|移动|滑过|划过|抚过|掠过|轻划|轻触|贴近|收回|收向)/;
    const touchHardBan = /(?:拿起|捧起|托起|搬起|抬起|举起|放到|放上|递给|交给|交接|转动|转向|旋转|翻转)|(?:将|把).{0,10}(?:摆台|摆件|产品|整件|框体|面板).{0,12}(?:移到|移动)/;
    if (affirmative.some(original => {
      if (touchHardBan.test(original)) return true;
      const part = normalizeSafeClauses(original);
      if (fingerMoveOnly.test(part)) return false;
      return !cameraToProduct.test(part)
        && !(cameraAroundProduct.test(part) && !handOrSpinVerb.test(part))
        && !focusOrLightToProduct.test(part)
        && (forward.test(part) || reverse.test(part));
    })) return ['本方向摆台应从首帧原位站稳，创意正文却要求移动或重新放置摆台，请重新生成完整提示词'];
    return [];
  }
  if (affirmative.some(original => {
    const part = normalizeSafeClauses(original);
    return !cameraToProduct.test(part)
      && !(cameraAroundProduct.test(part) && !handOrSpinVerb.test(part))
      && !focusOrLightToProduct.test(part)
      && (forward.test(part) || reverse.test(part));
  })) return ['本方向摆台应从首帧原位站稳，创意正文却要求移动或重新放置摆台，请重新生成完整提示词'];
  if (framework.castType === 'none' && affirmative.some(part => /(?:一位|两位|三位|女主人|男主人|祖父|祖母|父亲|母亲|女孩|男孩|路人|讲解者|接待者|人物|有人|双手|伸手)/.test(part))) {
    return ['本方向全程无人，创意正文却安排了人物或手，请重新生成完整提示词'];
  }
  return [];
}
export function ensureOrnamentPrompt(prompt, profile, direction, sceneStyleConfig) {
  const text = String(prompt || '');
  const config = sceneStyleConfig ?? sceneStyleConfigFromPrompt(text);
  const rawBody = text.includes('【摆件创意正文】') ? text.split('【摆件创意正文】').at(-1).trim() : text.trim();
  const body = rawBody.replace(/【摆台场景与服饰风格】[\s\S]*?【\/摆台场景与服饰风格】/g, '')
    .replace(/^【跨镜头人数锁定】[^\n]*\n?/gm, '')
    // 用户复用旧的右侧最终提示词时，清理上轮按方向删图附带的冲突说明。
    .replace(/^【本方向视频参考图】[^\n]*\n?/gm, '')
    .replace(/^【本款摆件参考图】[^\n]*\n?/gm, '').trim();
  const styleRule = ornamentSceneStyleRules(config, direction);
  const castRule = ornamentCrossShotCastRule(ornamentPromptFramework(direction));
  const durationLine = body.match(/(?:^|\n)(总时长[:：]\s*\d+\s*秒)\s*$/);
  const bodyWithCastRule = !castRule ? body : durationLine
    ? `${body.slice(0, durationLine.index).trimEnd()}\n${castRule}\n${durationLine[1]}`
    : `${body}\n${castRule}`;
  return `${ornamentPhysicalRules(profile, direction)}${styleRule ? `\n${styleRule}` : ''}\n\n【摆件创意正文】\n${bodyWithCastRule}`;
}
export function ornamentProfileFromPrompt(prompt) {
  const text = String(prompt || '');
  if (!text.includes(ORNAMENT_MARKER)) return null;
  let profile;
  try { profile = JSON.parse(text.match(/产品档案：([^\n]+)/)?.[1] || '{}'); }
  catch { throw Object.assign(new Error('摆件档案标记损坏，请重新生成提示词'), { statusCode: 400 }); }
  requireCurrentOrnamentProfile(profile);
  return normalizeOrnamentProfile(profile);
}
export function buildOrnamentIdeasRequest(profile, plan, batch, variationRound, style, avoidIdeas = []) {
  const frameworks = ORNAMENT_FRAMEWORKS.slice(batch * 10, batch * 10 + 10);
  const count = frameworks.length;
  const previous = Array.isArray(avoidIdeas) ? avoidIdeas.filter(item => typeof item === 'string').slice(0, 12).map(item => item.slice(0, 500)) : [];
  return `你是短视频创意策划专家，为固定一体摆台生成${count}条可执行的带货视频创意方案，不是原样抄写动作模板。${ornamentIdeasPhysicalRules(profile)}
【本轮整体风格】${style.label || ''}：${ornamentEnvironmentDirection(style.direction)}
【用户素材计划】${JSON.stringify(plan)}
【本轮变化】当前为第${variationRound + 1}轮。同一动作方向不变，但人物、服装、装修、家具组合、配色和光线应形成新的具体执行版本。
【历史避重】${JSON.stringify(previous)}
框架只固定动作机制、顺序、接触关系和景别，框架中的书房、茶室等是功能区域，不锁定新中式装修；按所选整体风格重新设计墙面、家具、灯具、软装和服装，不因产品正面是书法、佛像或红底而自动改回新中式。用户指定的场景、人物、声音和其他要求在不改变产品物理结构与动作方向的前提下落实。
${ornamentSceneStyleRules({ style: { ...style, wardrobe: [] }, scene: plan.scene, character: '', variationIndex: variationRound * 3 }, 44)}
红布揭幕仅用于第25、29、32号，其他方向不添加红布或其他框架动作。
【本批${count}个固定动作方向，严格按顺序一一展开】
${frameworks.map(f => {
  const wardrobe = Array.isArray(style.wardrobe) ? style.wardrobe : [];
  const color = wardrobe.length ? wardrobe[(f.directionNumber - 1 + variationRound * 3) % wardrobe.length] : '';
  const shotRule = ornamentDirectionShotRule(f);
  return `${f.directionNumber}. ${f.title}：${f.action}${shotRule ? `；景别：${shotRule}` : ''}${f.castType ? `；可见人物：${{ none: '无人', single: '仅一人', multi: '多人，按本条指定人数' }[f.castType]}` : ''}${color ? `；若出现人物，服装主色为${color}，款式、面料按本轮风格` : ''}${ORNAMENT_RED_CLOTH_DIRECTIONS.has(f.directionNumber) ? `\n${ornamentRedClothRule(f.directionNumber)}` : ''}`;
}).join('\n')}
【每条方案要求】
1. 只输出标题与一句话核心创意，不输出完整视频提示词。标题能看出动作和景别，summary必须写具体空间布局、至少2—3件与所选风格协调的家居陈设、明确的光线和配色；前42号严格保持本条可见人数，不因用户计划中的通用人物偏好增加或减少人物，家庭多人场景保持本条指定的代际与性别组合；有人物时写出具体服装款式、面料、主色及自然动作，无人方向不加人物。局部特写只描述原景别内实际可见的背景，不为了交代陈设增加全景或塞入道具。
2. 把对应固定方向的初始状态、背景人物活动、运镜、结束状态融入该场景；只换房间名称或加一个风格形容词不算落实风格。每条一镜到底；结尾留完整展示，不新增剧情、跳切或其他框架动作。无人方向只有框架指定的摄影机运镜或对焦，固定机位保持静态；家具、桌柜、摆台及背景陈设不能自行运动。有人的静态陈列方向只允许指定人在后景活动，人物实际操作的小物件才可移动，不伸手碰产品。
3. 仅各指定的人物互动方向（01/02/18/20单人落台、09/10/31落台缓推、05/16/41双人交接、25/29/32红布揭幕、11轻扶微调、34指尖轻划）按各自固定动作完整执行，不能将其动作传播到其他静态方向。始终按本次厘米尺寸呈现产品；产品材质、结构和正面图案保持本次档案，场景材料不移植到产品上。
4. 第25、29、32号如在本批，保持开场不透明红布遮盖、手持续抓持向上侧揭布、结尾完整展示的动作，只按风格改变环境和服装。无人方向与局部特写继续保持各自景别。
5. 严格只输出合法JSON数组，按上述顺序恰好${count}项，每项包含title、summary；不输出解释或markdown。不得混入挂画或贴画的尺寸、安装或卷展规则。`;
}
export function buildOrnamentVideoRequest(profile, idea, context, style) {
  const f = ornamentPromptFramework(idea.directionNumber); const range = ornamentDuration(idea.durationMin || context.durationMin, idea.durationMax || context.durationMax);
  const mode = ornamentMotionMode(f);
  const isEmptyScene = f.castType === 'none';
  const sceneContext = isEmptyScene ? { ...context, character: '', previousPrompt: '', avoidElements: [] } : context;
  const fixedCamera = ORNAMENT_FIXED_CAMERA_DIRECTIONS.has(f.directionNumber);
  const actionInstruction = mode === 'placement'
    ? '只按本方向描述一位人物从腰侧托扶、一次落台、整件立稳与撤手的先后顺序；撤手后摆台与台面的接触点及朝向固定，不再转向或滑动，摄影机保持固定中景。'
    : mode === 'placement-push'
      ? '先描述一位人物腰侧托扶、一次轻放落台、立稳与双手撤离退开，等撤手彻底完成后摄影机才沿正面中轴缓慢直线前推至清晰完整正面并停留；落稳后摆台原位不动，不跳切、不侧绕。'
    : mode === 'handoff'
      ? '只按本方向描述赠送者先走近两三步、接收者接稳的单次腰侧交接，禁止原地贴身互递，不追加落台，摄影机保持固定中景。'
    : mode === 'carry-reveal'
      ? '先描述一位人物腰侧托持盖有不透明红布的摆台一次轻放立稳，撤开一手后再由另一手抓红布上角向上及侧方连续揭开并拿在侧外，露出一直位于布下的完整正面；摄影机保持固定中景。'
    : mode === 'handoff-reveal'
      ? '描述来客腰侧托持盖有不透明红布的摆台走近主人两三步停步，由主人手抓红布上角向上及侧方连续揭开并拿在侧外，露出一直位于布下的完整正面；全程不落台，摄影机保持固定中景。'
      : mode === 'reveal'
        ? '只描述一位揭幕者手抓红布上角揭开，布移动、摆台不动；结尾完整露出产品。'
      : mode === 'adjust'
        ? '描述一位人物在侧方轻扶左右外框贴台小幅摆正约5度后撤手微笑欣赏；底边不离台、不翻转，撤手后摆台完全静止，摄影机保持固定中景。'
      : mode === 'touch-detail'
        ? '极近景仅一只干净纤细的手入镜，指尖轻划正面主图与文字表面展示细腻做工后收向侧外；摄影机极慢正面微移，摆台全程原位不动，保持平面印刷属性。'
        : mode === 'lecture'
          ? '只描述一位讲解者在产品后方示意，两手停在左右两侧的空处后收回；摄影机保持固定中近景，摆台始终原位不动。'
        : isEmptyScene
          ? (f.directionNumber === 44
            ? '首帧摆台和桌柜已经站稳，始终无人、无手；摄影机固定在原位，只做一次连续对焦变化，场景陈设及摆台全程原位静止，绝不自行移动或转动。'
            : fixedCamera
              ? '首帧摆台和桌柜已经站稳，始终无人、无手；摄影机固定在原位不推拉摇移，场景陈设及摆台全程原位静止，绝不自行移动或转动。'
              : '首帧摆台和桌柜已经站稳，始终无人、无手；场景陈设及摆台全程原位静止，绝不自行移动或转动。仅由摄影机沿本方向指定路径平稳移动，不要让桌子或摆台运动来代替镜头。')
          : (fixedCamera
            ? '摆台从首帧到结尾原位站稳，绝不自行移动或转动；人物仅在指定后景完成本方向生活动作，只有人物实际操作的小物件可移动，不触碰摆台；桌柜及背景布局固定，摄影机保持固定机位，不推拉摇移。'
            : '摆台从首帧到结尾原位站稳，绝不自行移动或转动；人物仅在指定后景完成本方向生活动作，只有人物实际操作的小物件可移动，不触碰摆台；桌柜及背景布局固定，仅由摄影机沿本方向路径平稳运动。');
  const contactRule = f.directionNumber === 36 ? '' : isPlacementLikeMode(mode)
    ? '正面或前侧视角中支撑件完全位于产品背后；只有人物手持阶段下边框离开台面，落稳后贴合台面。严禁把图2背面支撑画到正面或下边框前方，严禁添加底座或前托脚。'
    : isHandoffLikeMode(mode)
      ? '正面或前侧视角中支撑件完全位于产品背后；摆台全程由人物腰侧托扶交接，下边框不接触台面，严禁添加底座或前托脚。'
      : '正面或前侧视角中支撑件完全位于产品背后，正面下边框直接贴合台面，严禁把图2的背面支撑画到正面或下边框前方，严禁添加底座或前托脚。';
  return `输出可直接生成视频的中文完整提示词。${ornamentPhysicalRules(profile, f.directionNumber)}\n【已按风格展开的创意方案】标题：${idea.title || f.title}；核心创意：${idea.summary || f.action}\n继承方案中具体的空间布局、家具陈设、配色和光线，按本方向实际动作细化为连续时间轴；若旧摘要包含与人数或产品动作冲突的内容，保留其场景信息并舍弃冲突动作。当前固定动作、景别和运镜规则优先于旧方案；产品结构、真实厘米尺寸和参考图优先于任何描述。${f.castType ? `【本方向人数】${{ none: '无可见人物', single: '恰好一位可见人物', multi: '多人，严格按固定方向指定的身份与人数' }[f.castType]}；每个镜头遵守同一人数身份限制。` : ''}${contactRule}\n用户计划：${JSON.stringify(sceneContext)}\n${Number(context.elementVariationIndex) > 0 ? (isEmptyScene ? '【换元素】仅在不同版本之间重新选定环境家具、灯光和配色；同一条视频内桌柜与所有陈设原位固定，摆台及可见人数保持本方向规定。' : '【换元素】仅在不同版本之间更换环境、指定人物服装和空间配色；同一条视频内桌柜及陈设保持原位，人物身份及产品物理信息保持一致。') : ''}${context.previousPrompt || context.avoidElements?.length ? '历史提示词仅供避重，不继承其中与本方向冲突的动作、人数或尺寸。' : ''}\n${ornamentSceneStyleRules({ style, scene: context.scene, character: isEmptyScene ? '' : context.character, variationIndex: context.elementVariationIndex }, f.directionNumber)}\n${actionInstruction}风格中的木材、石材和织物仅用于环境，不改变本款产品结构与材质。必须遵守固定框架，一镜到底；按本方向分时间段描述开场、唯一主动作或运镜、结尾稳定展示，不加额外剧情或动作。时长取${range.durationMin}至${range.durationMax}之间整数；以“总时长：X秒”结尾。`;
}
