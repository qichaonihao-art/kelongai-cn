import { normalizeOrnamentSize, ornamentSizeRule } from './ornament-size.mjs';
// 固定一体摆台：以32、33号马到成功镜头为主要动作参考。
export const ORNAMENT_RED_CLOTH_DIRECTION = 29;
export const ORNAMENT_RED_CLOTH_DIRECTIONS = new Set([29, 45, 46]);
export const ORNAMENT_MOVING_DIRECTIONS = new Set([2, 41, 45, 46]);
export const ORNAMENT_HAND_ONLY_DIRECTIONS = new Set([29, 49]);
export const ORNAMENT_BACK_DIRECTIONS = new Set([17, 27, 36, 39]);
export const ORNAMENT_ORBIT_DIRECTIONS = new Set([21, 22, 25, 26]);
export const ORNAMENT_UNMANNED_DIRECTIONS = new Set([17, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31, 33, 34, 35, 36, 37, 38, 39, 40, 44, 47, 48, 50]);
export const ORNAMENT_SINGLE_SHOT_DIRECTIONS = new Set([...ORNAMENT_UNMANNED_DIRECTIONS, ...ORNAMENT_HAND_ONLY_DIRECTIONS]);
export const ORNAMENT_STRUCTURE_VERSION = 'current-product-views-v1';
export function ornamentReferenceMode(direction) {
  const n = Number(direction);
  if (ORNAMENT_BACK_DIRECTIONS.has(n)) return 'back';
  if (ORNAMENT_ORBIT_DIRECTIONS.has(n)) return 'orbit';
  return 'front';
}
export const ORNAMENT_STRUCTURE_RULE = '【本款固定一体摆台结构】主体与支撑结构保持固定连接，支撑件仅位于产品背面并向后撑地；从正面及前侧角度拍摄时，支撑件完全被主体遮挡在背后、正面不可见，正面下边框直接贴合台面站立，正面无底座、无前托脚、无前伸支架，严禁将背面支撑件画到正面或下边框前方。本款为单面图案摆台，背面仅为背板与后置支撑，绝对没有正面图案、题字或双面印刷。保留本款参考图可见的边框轮廓、颜色、表面、背面和支撑结构。只描述图片能确认的细节；看不准的材质、厚度和连接方式保持未知。产品图案、题字和图内光影留在产品表面，不变为独立实物或动画。保持本款连接和摆放状态，不拆装支撑结构。';
export const ORNAMENT_SINGLE_INSTANCE_RULE = '【单件唯一与单面图案锁定】整个场景与全片自始至终有且仅有一件本款摆台，严禁出现两件摆台背靠背折线拼接、并排摆放，严禁在运镜横移、前景揭示或缓退时在桌面、柜面或背景凭空冒出第二件摆台。本款为单面图案摆台，背面严格以本款实拍图为准，绝无正面图案或双面印刷。';
export function ornamentSingleInstanceRule(direction = 0) {
  const n = Number(direction) || 0;
  if (ORNAMENT_BACK_DIRECTIONS.has(n)) {
    return '【单件唯一与背面视角锁定】整个场景与全片自始至终有且仅有一件本款摆台，严禁复制出第二件或生成双支架。本款为单面图案摆台，本方向从第0秒到最后一帧只拍实拍背面与小角度侧后方，严禁转到正面、严禁背面出现正面图案。';
  }
  if (ORNAMENT_ORBIT_DIRECTIONS.has(n)) {
    return '【单件唯一与大弧环绕锁定】整个场景与全片自始至终有且仅有一件本款摆台，严禁把正背面参考图拼成背靠背两块板或生成双支架。本款为单面图案摆台，背面严格以图2实拍为准，绝无正面图案或双面印刷。仅摄影机绕同一件静止摆台沿本方向指定的单段大弧线连续经过真实侧沿，不折返、不跳切、不让摆台自行旋转。';
  }
  if (n > 0) {
    return '【单件唯一与正面视角锁定】整个场景与全片自始至终有且仅有一件本款摆台，严禁出现第二件摆台、严禁背靠背拼接或在运镜时凭空多出另一件摆台。本款为单面图案摆台，本方向全程保持正面或不超过25度的前侧视角，严禁摄影机绕到背面、严禁摆台翻转或自行旋转。';
  }
  return ORNAMENT_SINGLE_INSTANCE_RULE;
}
export function ornamentStructureRule(direction = 0) {
  const n = Number(direction) || 0;
  if (n > 0 && ORNAMENT_BACK_DIRECTIONS.has(n)) {
    return '【本款固定一体摆台背面结构】本方向只展示本款背面实拍结构：背板、紧贴最底边下沿中央的固定件（绝不在背板正中高度）与从底边向后斜伸落台的同一件弯折细金属线撑件保持固定连接，不拆装、不变成双支架、不转到正面。';
  }
  if (n > 0 && ornamentReferenceMode(n) === 'front') {
    return '【本款固定一体摆台结构】本款为单面平面装饰摆台，下边框直接贴合台面稳定站立，正面仅见完整边框与平面主图，正面无底座、无前托脚、无任何外露支架。保留本款正面参考图可见的边框轮廓、颜色和平面图案，图案、题字和图内光影静止附着在产品表面，不变为独立实物或动画，不拆装结构。';
  }
  return ORNAMENT_STRUCTURE_RULE;
}
export function ornamentAestheticRule(direction = 0) {
  const n = Number(direction) || 0;
  if (n > 0 && (ORNAMENT_UNMANNED_DIRECTIONS.has(n) || ORNAMENT_HAND_ONLY_DIRECTIONS.has(n))) {
    return '【构图美学与光影质感】桌面与场景镜头机位与摆台中心略平齐或微俯约5至10度，摆台稳居画面视觉中心偏下区域；底部保留一小段干净木面或石材台面，产品周边高度克制留白（近处最多1件纤细低存在感陪衬，不堆砌杂物），其余家居陈设布置在中后景形成柔和虚化的空间纵深。环境墙面与家具优先采用低饱和素雅配色（如米白、月白、暖灰、浅燕麦、深胡桃木等），避免高饱和杂色抢夺产品视觉重心。采用克制的顶侧暖白轮廓光与均匀通透的正面补光，在可见边框边缘形成细腻自然微光，背景大光圈柔和虚化，无生硬过曝反光块或暗黄滤镜。';
  }
  return ORNAMENT_AESTHETIC_COMPOSITION_RULE;
}
export const ORNAMENT_STATIC_RIGID_RULE = '【摆台原位绝对静止锁】本方向摆台从第0秒到最后一帧与台面刚体贴合，相对桌面零位移、零自转、零滑动、零漂移；所有横移、扫拍、小弧环视、升降、缓推、缓退都纯粹是摄影机移动，摆台本身绝不自行旋转、转向或大幅移动，无人触碰时物体绝对静止。';
export const ORNAMENT_AESTHETIC_COMPOSITION_RULE = '【构图美学与光影质感】桌面与场景镜头机位与摆台中心略平齐或微俯约5至10度，摆台稳居画面视觉中心偏下区域；底部保留一小段干净木面或石材台面，产品周边高度克制留白（近处最多1件纤细低存在感陪衬，不堆砌杂物），其余家居陈设布置在中后景形成柔和虚化的空间纵深。环境与人物服饰优先采用低饱和素雅配色（如米白、月白、暖灰、浅燕麦、深胡桃木等），避免高饱和杂色抢夺产品视觉重心。采用克制的顶侧暖白轮廓光与均匀通透的正面补光，在可见边框边缘形成细腻自然微光，背景大光圈柔和虚化，无生硬过曝反光块或暗黄滤镜。';
export function ornamentReferenceGuide(hasSide, mode = 'all') {
  if (mode === 'front') {
    return '【本款摆件参考图】图1是本款唯一正面参考图，决定正面图案、题字、颜色及可见外形（正面下边框直接贴合台面，正面无任何支架、托脚或底座；后置支撑隐藏在背面不可见）。全片有且仅有一件本款摆台，严禁复制出第二件、并排或背靠背拼接，严禁镜头绕到背面。不复制图片里的背景、手或道具。';
  }
  if (mode === 'back') {
    return '【本款摆件背面实拍图】仅图1为本款背面的权威外观依据。严格复制图中可见的背板纹理、紧贴最底边下沿中央的固定件（绝不在背板正中高度）与从底边向后斜伸落台的同一件弯折细金属线撑件的形状、连接及落台关系；线材的两段不能解释为左右分置的两套支架。看不清的连接细节不补造。第0秒起直接展示背面或侧后方，镜头始终留在背面一侧，不转到正面，不生成第二块板或第二套支架。只更换实拍背景为本条指定场景，不复制原图的桌面、手或道具。';
  }
  if (mode === 'orbit') {
    return '【同一件摆台的正背面参考】图1是本款正面，图2是同一件本款摆台的背面实拍；两图是同一块框体的前后两面，不是两件摆台。摄影机按本方向指定的单段弧线连续绕过真实侧沿，正面逐渐变窄、侧沿短暂可见、背板逐渐露出，或者沿相反方向连续返回；任一时刻只有这一件摆台。背板、紧贴最底边下沿中央的固定件（绝不在背板正中高度）和从底边向后斜伸落台的同一件弯折细金属线撑件严格以图2为准，不能把两图拼成背靠背的两块板、不能生成双支架。摆台始终不动，不复制参考图里的背景和手。';
  }
  return `【本款摆件参考图】图1是本款正面，决定正面图案、题字、颜色及可见外形（正面下边框直接落台，正面无任何支架、托脚或底座）。图2是同一款的背面，决定背面颜色、纹理和后置支撑连接；该支撑件仅在背面并向后撑地，正面镜头中完全被挡在背后不可见，严禁把图2的背面支撑画到图1正面下方或前侧，更严禁把图1和图2生成成两件并排或背靠背的摆台。${hasSide ? '图3是同一款的侧面，补充侧沿、厚度和后撑角度。' : '侧沿仅展示正面或背面图能确认的部分。'}结合各角度保留本款唯一一件实物外观，不复制图片里的背景、手或道具。`;
}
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
  ["玄关迎归安静陈列", "摆台从首帧站稳在玄关边柜前侧，完整正面清晰；后景人物从门边走入、在远处停下换鞋，动作完成后画面留给原位摆台。镜头固定中远景，人物不拿摆台、不走过产品前方。"],
  ["客厅边柜自然落台", "人物只做一次有来由的布置：从边柜旁腰侧托扶整件摆台，轻放到预留空位，摆台下边框贴稳台面、整件立稳后双手撤离；随后静留完整摆台与客厅。固定中景，不把产品从画面左边搬到右边再搬回。"],
  ["书房阅读前景陈列", "摆台已站稳在书桌靠镜头的一侧，后方人物坐着读书、自然翻完一页后继续阅读；摄影机固定，摆台始终清晰，人物与书本在后景柔和虚化，不碰或遮挡产品。"],
  ["茶室闲谈前景陈列", "摆台已站稳在茶桌干燥的前侧，两位人物在后方落座低声交谈并相视点头；镜头固定中远景，完整摆台持续清晰，茶具与人留在背景，不伸手转动产品。"],
  ["办公柜会客背景", "摆台已站稳在办公边柜前侧，后方两人在会客区坐下交谈，保持坐姿完成这段自然互动；镜头固定，前景产品清晰完整，人物柔和虚焦且不穿过产品。"],
  ["玄关归家后缓推摆台", "摆台从首帧原位站稳在玄关柜，远处人物走入后停在换鞋区；人物动作完成，摄影机才沿柜面缓缓向产品靠近，末尾停在完整正面而不是突然跳到极近特写。"],
  ["客厅谈笑缓推摆台", "摆台从首帧站稳在客厅茶几前侧，后方家人已坐着轻声谈笑；摄影机沿茶几缓慢直线靠近完整摆台，家人留在柔焦背景，结尾停在产品完整正面与下边框落台接触。"],
  ["书房阅读缓推主图", "摆台原位站稳在书桌前侧，后方人物持续安静阅读；摄影机从带书桌与人物的中景连续缓推到摆台主图近景，不要求人物改变姿势或额外示意，末尾稳定停留。"],
  ["茶席生活缓推内容", "摆台原位站稳在茶桌干燥侧，后方人物在另一侧缓慢完成一次斟茶，茶壶与水远离产品；摄影机等倒茶动作结束后才平稳靠近摆台正面，结尾保留完整产品或真实主图近景。"],
  ["餐边柜备餐后缓推", "摆台原位站稳在餐边柜前侧，后景人物在餐桌上放好一只餐具并撤手；这个动作结束后摄影机缓慢靠近柜上完整产品，末尾稳住，不让餐具越过产品正面。"],
  ["玄关纵深侧移迎归", "摆台站稳在玄关柜前侧，后方人物从门边走到换鞋区，不经过产品前方；摄影机沿柜面缓慢侧移一小段，让门厅与摆台产生层次，末尾留住完整正面与台面。"],
  ["客厅家人背景扫拍", "摆台站稳在茶几靠镜头一侧，后方家人坐在沙发上自然交谈；摄影机沿桌边低速横移，产品始终清晰，人物保持柔焦、不伸手碰摆台，末尾稳住。"],
  ["书桌阅读纵深扫拍", "摆台站稳在书桌前侧，后方人物翻完一页继续阅读；摄影机沿桌沿缓慢侧移，书页只在背景变化，完整摆台正面不被人或书遮挡。"],
  ["茶台待客侧向扫拍", "摆台站稳在茶台干燥前侧，背景两人在座位上交谈，一人端起茶杯后稳稳放回；摄影机沿茶台短距离侧移，不穿过茶具或热水，最后停在完整摆台。"],
  ["餐边柜餐叙扫拍", "摆台站稳在餐边柜前侧，后方家人在餐桌旁坐着聊天；摄影机从柜的一侧缓慢横移到产品正面，桌柜与人形成纵深，末尾保留产品完整轮廓和小段台面。"],
  ["办公会客纵深扫拍", "摆台站稳在会议桌前缘干净一侧，后方两人落座交谈；摄影机沿桌沿缓慢侧移，产品保持清晰完整，背景仅柔和显示人物活动，不把摆台移到人手里。"],
  ["窗边背面结构陈列", "无人场景，第0秒起从背面偏侧角度拍摄已站稳在窗边柜上的同一件摆台。背板、紧贴最底边下沿中央的固定件（绝不在背板正中高度）和从底边向后斜伸落台的实拍同一件细金属线撑件保持清晰；摄影机在背面一侧缓慢短移并停稳，全片不转到正面，不添第二套支架。"],
  ["床头阅读背景扫拍", "摆台站稳在宽敞床头柜前侧，后方人物倚靠床头安静读书；摄影机沿柜面慢移，台灯和书不遮挡正面，最后保持产品完整且人物柔焦。"],
  ["开放书架层板扫拍", "无人场景，摆台站稳在开放书架宽敞层板的前侧，旁边只留少量书册；摄影机在层板外缓慢侧移，以书架边线形成纵深，绝不进入层板内部或遮住产品。"],
  ["陈列台聚光扫拍", "无人场景，摆台站稳在简洁展台，暖白局部灯光照亮正面，后方空间柔和虚化；摄影机沿展台短移到近正面后停止，保留完整产品正面、干净下边框与台面接触（正面无外露支架）。"],
  ["客厅正面绕至侧后", "无人场景，同一件摆台从首帧站稳在客厅边柜，摄影机从正面偏左缓慢沿一条连续约150度弧线绕至侧后方，先见正面、经过真实侧沿、最后看见实拍背板和撑件。主体绝对不转、不复制、不跳切、不再返回正面；到位后稳定停留。"],
  ["茶室背面绕至正面", "无人场景，同一件摆台从首帧站稳在茶室边柜，摄影机从侧后方沿一条连续约150度弧线缓慢绕至正面，先见实拍背板与撑件、经过真实侧沿、最后展示完整正面图案。主体绝对不转、不复制、不跳切、不再返回背面；到位后稳定停留。"],
  ["陈列柜略高机位下降", "无人场景，摆台原位绝对静止站稳在陈列柜，仅摄影机从略高的三分之四角度小幅下降到自然正面；柜体线条与桌面始终交代空间，完整边框与正面贴台状态清晰可见，后撑隐于背后不前露，不夸大顶边厚度。"],
  ["茶几台面机位升起", "无人场景，摆台原位绝对静止站稳在茶几上，仅摄影机从接近桌面的正前方缓慢升到自然视线高度；后方沙发形成柔和纵深，始终看见完整产品与台面，不钻到框底或背面，正面下边框直接贴合台面、无外露支架。"],
  ["玄关右侧正面绕至背面", "无人场景，同一件摆台从首帧站稳在玄关柜，摄影机从右前方沿一条连续约150度大弧线绕至侧后方；正面逐渐变窄、真实侧沿经过画面、实拍背板与同一件撑件自然露出。只拍这一段完整环绕，到位后停稳，不增加前景遮挡、人物或第二段动作。"],
  ["书房左后背面绕至正面", "无人场景，同一件摆台从首帧站稳在书房柜，摄影机从左后方沿一条连续约150度大弧线绕至正面；实拍背板与同一件撑件逐渐变窄、真实侧沿经过画面、完整正面图案自然露出。只拍这一段完整环绕，到位后停稳，不增加前景遮挡、人物或第二段动作。"],
  ["书房背面短弧展示", "无人场景，第0秒起从背面偏侧角度拍摄已站稳在书房柜面上的同一件摆台。摄影机只在背面一侧做一次约15度的小弧移动，背板、紧贴最底边下沿中央的固定件（绝不在背板正中高度）和从底边向后斜伸的细金属线撑件始终属于同一件实物，末尾停稳；不绕到正面，不变成双支架。"],
  ["玄关桌沿斜向扫视", "无人场景，摆台原位绝对静止、零自转地站稳在玄关柜前侧；仅摄影机沿桌沿斜向短移，门厅和柜面产生自然纵深，完整摆台始终清晰，结尾略靠近正面但不推成局部。"],
  ["红布揭幕展示", "开场摆台已经站稳在台面，正面主图由一块不透明红布遮盖；一只手抓住红布上角，向上并向侧方连续揭开，真实布料逐渐露出完整摆台；红布最后被手持带到主体侧外，摆台与固定支架全程原位不动，完整正面清楚展示，镜头仅轻推。可换玄关柜、书桌、茶台或陈列柜等场景，红布与揭幕动作保持不变。"],
  ["正面整体推进主图", "无人场景，从完整摆台和少量台面开场，摄影机沿正面缓慢直线前推到真实主图特写，产品原位不动，结尾稳定停留。"],
  ["玄关空间缓推整体", "无人场景，摆台原位站稳在玄关边柜；摄影机从带一小段门厅和柜体的中远景沿柜面缓推到产品中景，完整摆台正面与下边框落台始终在画面内，结尾停住，不跳到局部。"],
  ["办公会谈背景缓推", "摆台原位站稳在会客桌前侧，两人在后方坐着交谈；摄影机从包含桌面与人物的中远景缓推到清晰完整的摆台，背景人物逐渐柔焦，结尾保留桌面接触与完整正面。"],
  ["茶室陈列缓退见空间", "无人场景，摆台原位站稳在茶室边柜；摄影机从完整产品的中近景平稳后退至可见茶席、柜体和后方座位的中远景，产品仍在清晰前景，借纵深而不是扩大实物保持主体感。"],
  ["主图特写缓退见整体", "无人场景，从真实主图局部特写开场，摄影机沿正面平稳缓退，逐渐露出完整边框和少量台面，产品始终原位站稳。"],
  ["边框转角细节", "近景展示本款边框可见的转角，镜头沿短段直线边框移到相邻正面图案；接缝与框线稳定，不改变材质和形状。"],
  ["本款背面与支撑结构", "第0秒起直接从侧后方中近景开场，摆台原位绝对静止，摄影机沿背板缓慢轻微侧移，展示本款背面照片可见的颜色、表面纹理、后置固定支撑及其与台面的接触关系；全程只拍背面与侧后方，不从正面绕到背面，背面绝无正面图案，保持连接不拆装。"],
  ["主纹样近景巡游", "仅沿本款正面真实主图做一次短距离连续移动，保留色彩、笔触与平面图像光影；图案不变成真实浮雕或会动的实物。"],
  ["题字与落款阅读", "近乎正面沿真实题字短距离横移到可见落款，没有落款则结束在题字；逐帧文字不改字，不补写宣传词。"],
  ["背面固定件与落台细节", "第0秒起从背面近景拍摄本款实拍可见的紧贴最底边下沿中央的固定件（绝不在背板正中高度）与从底边向后斜伸落台的同一件弯折细金属线撑件，摄影机仅沿背板下沿短移到线材落台处后停稳；保持背板、固定件、线材和台面的连接连续，不转正面，不猜测看不清的内部结构。"],
  ["平面表面侧光纹理", "近乎正面以小幅摄影机侧移展示本款真实图面纹理；保持平面印刷属性，只有参考确认的光泽才出现自然微反射。"],
  // 同行视频取样：730 00–04/18–24；431 00–04/20–22/38；617 08–18/26–36。
  ["双人礼赠交接", "来客（赠送者）从客厅或玄关一侧迈步走近迎接的主人（走两三步形成自然登门赠礼动线），在腰侧双手托扶整件摆台底边与侧边；走近停步后向主人微笑呈递，主人从底边与侧边接稳后赠送者自然撤手；主人继续在腰侧稳稳托住整件，完整正面朝向镜头并点头致谢。摄影机固定中景，只拍这次走近呈递并接稳的完整过程，禁止两人原本贴身原地互递，不举到胸前摆拍，不追加立刻放回同一张桌边的动作；正面无外露支架。"],
  ["家人围看自然交流", "摆台预先站稳在茶几前侧，后方两位家人坐着轻声交流并相视微笑，一人仅在产品侧边轻示意，双手不搬动产品；前景完整摆台始终清晰，后方人物柔和虚焦，固定机位持续记录这段互动。"],
  ["讲解者俯身指引", "摆台预先站稳在桌面，讲解者站在桌后自然俯身，双手分别停在产品左右两侧的空处摊掌指引，随即收手并看向镜头；不触碰、不遮住正面。镜头固定中近景，清楚保留讲解者面部、双手、摆台完整正面与下边框落台（正面无外露支架）。"],
  ["茶席前景焦点交接", "摆台预先站稳在茶席后侧的干燥台面，开场前景茶杯轻虚化、完整摆台可见；摄影机固定不横移，以一次缓慢连续的对焦将清晰焦点从前景茶杯交给后方摆台，结尾产品完整正面与下边框贴合台面清晰稳定（正面无外露支架），茶具不遮挡主图，也不增添水汽。"],
  ["托持盖布摆台落台揭幕", "人物在玄关柜或客厅边柜旁腰侧双手稳稳托持着盖有不透明红布的整件摆台，先自然轻放到预留台面空位；待摆台下边框贴稳台面、整件立稳后先撤开一手，另一只手抓住红布上角向上并向侧方连续揭开，真实布料逐渐露出一直位于布下的完整正面摆台，红布被手持带到主体侧外；摆台落稳后原位绝对静止，正面无外露支架，摄影机固定中景，结尾留出完整正面稳定展示。"],
  ["登门托呈红布摆台揭幕", "来客在客厅或玄关一侧腰侧双手稳稳托持着盖有不透明红布的整件摆台，先自然迈步走近迎候的主人两三步形成登门赠礼动线；停步后平稳托持，由主人伸手抓住红布上角向上并向侧方连续揭开并拿在侧外，真实布料逐渐露出一直位于布下的完整正面摆台，两人相视微笑；红布全程由手抓持不消失，摆台正面朝向镜头且正面无外露支架，禁止原地贴身互递，摄影机固定中景。"],
  ["上边框沿线至主图上部特写", "无人场景，摆台原位绝对静止、零自转；开场近景特写对准摆台顶部上方边缘的真实边框线条与转角，摄影机沿上边框缓慢平稳横移并顺势略向下带出相邻的正面主图上部局部画面；接缝、边框材质与平面图案稳定，不拉成全景，结尾稳住。"],
  ["侧边框沿线至画面局部特写", "无人场景，摆台原位绝对静止、零自转；开场近景特写对准摆台一侧竖向边框与外沿质感，摄影机沿侧边框缓慢平稳移动并自然切入相邻正面主图或题字局部；全片只走这一段短近景路径，保持平面印刷属性与真实边框线条，不改变产品结构与比例，结尾稳住。"],
  ["指尖轻划主图质感特写", "仅一只干净纤细的手入镜，摆台原位绝对静止、零自转；极近景特写对准摆台正面主图与文字区域，指尖从侧方轻轻贴近表面缓慢轻划过平面主图或题字，展示细腻光滑的印刷质感与精致做工；镜头配合极慢微移，平面图案不变成真实浮雕或实物，手部随后自然收向侧边不挡主体，结尾稳住。"],
  ["客厅电视柜大空间斜向扫拍", "无人场景，摆台原位绝对静止、零自转地立于现代客厅电视柜干净的一侧台面，旁侧仅留一支纤细枝景花瓶作低存在感陪衬，另一侧可见电视与低饱和墙面、暖白天花灯带及远处陈列柜纵深；摄影机与摆台中心略平齐，沿电视柜斜向低速平稳扫拍，底部保留一小段干净台面、上方留出开阔虚化客厅纵深，正面无外露支架，结尾稳住完整正面。"],
];
const shotGroups = [
  {"end": 5, "group": "人物与生活场景", "shotRule": "中景或中远景交代真实生活空间、完整摆台和人物位置；有人搬放时人与产品处于相近景深，只有本条指定的第2号允许碰摆台。其余方向摆台从首帧原位站稳、前景清晰，背景人物自然活动且可柔焦；固定机位，不推近、不切特写、不前送产品。指定动作完整结束后留出稳定展示时间。"},
  {"end": 10, "group": "生活场景缓推展示", "shotRule": "开场中景或中远景同时交代完整摆台、台面与后方生活空间；摆台从首帧站稳，背景人物只做本条指定的一件自然事情，不伸手触碰产品。若人物动作有明确终点，先让它完整结束，再让摄影机沿无障碍短路径连续缓推；其余方向背景活动可低强度持续。结尾按本条要求保留完整产品或主图近景，并稳定停留约一秒。全程一镜到底、对焦连续、不跳切或突然加速；人物在远景虚焦不意味着摆台与人同尺寸，不能放大产品、缩小家具或前送产品代替运镜。"},
  {"end": 20, "group": "场景纵深扫拍", "shotRule": "摆台从首帧原位站稳且正面清晰，桌柜与生活空间有真实前后层次。仅当本条写明背景人物时允许人物，人物只在后景做指定活动，不走过产品正面、不伸手搬动摆台；写明无人场景的方向保持无人。摄影机沿指定台面做一次平稳短侧移，完整产品正面、干净下边框和一小段台面持续可见，后撑隐于背后不前露；保留足够场景但不拉成空旷全屋，末段停稳，不加入第二种运镜。"},
  {"end": 28, "group": "场景小弧环视", "shotRule": "摆台原位绝对静止、零自转，完整正面、干净下边框与台面持续可见，后撑隐于背后不前露；仅当本条写明人物时允许后景人物自然活动，不增加搬运动作。仅摄影机做本条指定的一次小弧移、高度变化或侧移，正面偏转约20至25度以内，严禁摆台自行旋转、严禁绕到背面、不钻进产品、不改变实体尺寸；背景保留空间纵深，起停平稳，末尾停留。"},
  {"end": 34, "group": "产品与空间景别变化", "shotRule": "摆台从首帧原位站稳；仅当本条写明人物时允许人物在后景自然活动，其他方向保持无人。摄影机仅按本条指定路径连续缓推或缓退，既可到近景，也可停在完整产品中景或退至仍以产品为清晰前景的中远景；不能机械地把每条都推进主图特写。产品实体尺寸不变，景别依靠机位变化，平稳起停、连续对焦，结尾停留，不跳切或临时追加动作。"},
  {"end": 40, "group": "局部特写", "shotRule": "无人场景，不添加人物或手；围绕指定图案、文字或真实结构做一次短路径近景展示，不为了交代环境拉成全景，不改变产品比例、材质、结构或添加原图不存在的内容。"},
  {"end": 41, "group": "人物礼赠交接", "shotRule": "赠送者先从侧方自然走近两三步再完成腰侧礼赠交接，形成合理动线，禁止两人贴身原地短距互递；整件及背后固定支撑同步移动，接收者接稳后赠送者撤手，不追加立刻放回同桌动作；正面无外露支架，全程一镜到底，保持真实人物与摆台比例。"},
  {"end": 42, "group": "家人互动陈列", "shotRule": "前景完整产品为清晰视觉主体，背景人物在产品后方留出空间自然互动；固定机位，不推近、不切镜，不移动产品，也不让手挡住正面。"},
  {"end": 43, "group": "人物讲解展示", "shotRule": "讲解者位于已站稳摆台后方，面部与完整产品同时清晰可见，双手仅在产品两侧示意；固定机位，不将产品放大到与人物肩同宽，不以推进或剪辑代替动作。"},
  {"end": 44, "group": "静物景深交接", "shotRule": "无人场景，不添加人物或手；固定机位，以连续自然的对焦变化完成前景茶具到完整摆台的视觉引导，结尾产品始终清楚；不通过移动或缩放产品制造转场。"},
  {"end": 46, "group": "红布托持揭幕", "shotRule": "人物腰侧托持盖有不透明红布的整件摆台，先完成本条指定的落台站稳或走近停步，再由手抓住红布上角向上及侧方连续揭开并拿在侧外，露出一直位于布下的完整正面摆台；红布不凭空消失或透明化，摆台正面无外露支架，固定中景一镜到底，保持真实人物与摆台比例。"},
  {"end": 48, "group": "局部特写", "shotRule": "无人场景，不添加人物或手；摆台原位绝对静止、零自转，开场特写对准指定边框边缘，摄影机沿短路径平稳过渡到相邻正面局部画面，不拉成全景，不改变产品边框、比例或平面图案属性。"},
  {"end": 49, "group": "局部特写", "shotRule": "仅允许一只干净纤细的手入镜轻抚展示表面质感，无需人物露脸；摆台原位绝对静止、零自转，极近景微移不拉成全景，保持平面印刷属性不抠成浮雕，手部轻划后收至侧外，结尾留出清晰局部展示。"},
  {"end": 50, "group": "场景纵深扫拍", "shotRule": "无人场景，摆台从首帧原位绝对静止站稳在客厅电视柜干净台面，周边高度克制留白；机位与摆台中心略平齐，沿电视柜斜向低速短扫拍，底部保留一小段干净台面，上方及后方展现开阔虚化的样板间客厅与暖白灯带纵深，正面无外露支架，末段停稳。"},
];
export const ORNAMENT_FRAMEWORKS = entries.map(([title, action], index) => {
  const directionNumber = index + 1;
  const shot = shotGroups.find(item => directionNumber <= item.end);
  const backShotRule = '从第一帧到最后一帧只拍本款产品实拍背面与小角度侧后方，唯一一件摆台静止站稳；摄影机仅走本条写明的一段短路径，背板、紧贴最底边下沿中央的固定件（绝不在背板正中高度）、从底边向后斜伸落台的同一件细金属线撑件及其落台关系连续不变。镜头不绕到正面，不出现第二块摆台、双支架或额外动作，末尾停稳。';
  const orbitShotRule = '全片一镜到底，只拍同一件静止摆台的一次约150度大弧环绕，无人物动作、前景揭示或第二段运镜；摄影机匀缓经过真实侧沿，正背两面相互连接而非两件拼接。完整走完本方向起点到终点后停住，不折返、不切镜、不跳到终点；拍摄时间优先给完整环绕和收尾，不添加背景动作。';
  return { directionNumber, title, action, group: ORNAMENT_ORBIT_DIRECTIONS.has(directionNumber) ? '场景大弧环视' : shot.group, shotRule: ORNAMENT_BACK_DIRECTIONS.has(directionNumber) ? backShotRule : ORNAMENT_ORBIT_DIRECTIONS.has(directionNumber) ? orbitShotRule : directionNumber === ORNAMENT_RED_CLOTH_DIRECTION ? '' : shot.shotRule };
});
export function ornamentFramework(direction) {
  const framework = ORNAMENT_FRAMEWORKS[Number(direction) - 1];
  if (!framework) throw new Error(`摆件方向编号必须为1至${ORNAMENT_FRAMEWORKS.length}`);
  return framework;
}
export function ornamentDuration(min = 5, max = 10) {
  const durationMin = Math.max(4, Math.min(15, Math.round(Number(min) || 5)));
  return { durationMin, durationMax: Math.max(durationMin, Math.min(15, Math.round(Number(max) || 10))) };
}
export function ornamentRedClothRule() {
  return '【红布揭幕动作锁定】第0秒摆件已在台面稳定站立，正面主图被真实不透明红布盖住，可以看到布面形成的产品轮廓；不是开场无遮挡展示后再盖布。按所选总时长划分开场遮盖、手抓上角向上及侧方揭布、完整展示三个连续阶段。只移动布料，主体与固定支架位置和倾角不变。红布由手持续抓持，有自然褶皱、重力和连续轨迹，揭开后仍被手拿在主体侧外，不能凭空消失、淡出或透明化。布与主体真实接触，不穿过产品、不挂住支架、不带倒摆件；布移开时露出的是原本存在的同一产品，不是布内新生成或变身。结尾红布不遮挡正面，保留完整产品的展示时间。环境、人物服装、台面和光线可以变化，红布颜色、开场遮盖和揭布展示动作不可替换；允许仅手入镜，无需人物露脸。';
}
export const ORNAMENT_PRESENTATION_RULE = '【自然生活展示】只有本条明确要求搬放、托持或交接时人物才触碰摆台；搬放与托持须在腰侧自然托扶，落台站稳后撤手。不双手持框在胸前静止展示，不抱在身体正中央摆拍，不做肃立持框合影。明确无人镜头不增加人物或手。';
export function ornamentPresentationRule(direction = 0) {
  const n = Number(direction) || 0;
  if (n === 2) return '【自然生活展示】本方向仅做一次有来由的腰侧托扶轻放落台，下边框贴稳台面、整件立稳后双手撤离；不双手持框在胸前静止展示，不抱在身体正中央摆拍，不做肃立持框合影，不出现两人互相传递。';
  if (n === 41) return '【自然生活展示】本方向由赠送者先从侧方自然走近两三步再在腰侧呈递交接，接收者接稳后赠送者撤手，禁止原地贴身短距互递、无需落台；不双手持框在胸前静止展示，不抱在身体正中央摆拍。';
  if (n === 29) return '【自然生活展示】本方向仅一只手入镜抓住不透明红布上角向上及侧方连续揭布，无需人物露脸，摆台原位绝对静止不动。';
  if (n === 45 || n === 46) return '【自然生活展示】本方向人物在腰侧自然托持盖有不透明红布的整件摆台，按本方向步骤落稳或走近停步后再由手抓红布上角向上及侧方连续揭开，红布全程由手抓持不消失；不双手持框在胸前静止展示，不抱在身体正中央摆拍。';
  if (n === 43) return '【自然生活展示】本方向摆台从首帧原位静止站稳，讲解者位于桌后自然俯身、双手在产品两侧空处摊掌示意，不触碰、不搬动、不遮挡正面；不双手持框在胸前静止展示。';
  if (n === 49) return '【自然生活展示】本方向摆台从首帧原位绝对静止站稳，仅允许一只干净纤细的手入镜指尖轻划展示表面质感，无需人物露脸，不搬动产品。';
  if (n > 0 && ORNAMENT_UNMANNED_DIRECTIONS.has(n)) return '【纯无人静物展示】本方向全程为纯无人镜头，画面中严禁出现任何人物、人影或人手；摆台从第0秒到最后一帧原位绝对静止站稳，绝不移动、不翻转、不被触碰。';
  if (n > 0) return '【自然生活展示】本方向摆台从首帧原位绝对静止站稳，任何人与手均不触碰、不搬放、不转动、不传递摆台。人物只在指定后景自然活动，不走过产品前方；不双手持框在胸前静止展示，不抱在身体正中央摆拍，不做肃立持框合影。';
  return ORNAMENT_PRESENTATION_RULE;
}
export function ornamentShotContinuityRule(direction = 0) {
  const n = Number(direction) || 0;
  if (n > 0 && ORNAMENT_SINGLE_SHOT_DIRECTIONS.has(n)) {
    return '【单镜头连续锁定】全片严格仅使用1个连续镜头一镜到底，严禁任何切镜、硬切、跳切、瞬移或切换机位角度。本条只执行指定的唯一一段平稳运镜或动作，运动平稳起停，末尾给清晰产品至少约一秒稳定展示。全片有且仅有一件本款摆台，下边框与台面接触位置连续，绝不凭空多出第二件摆台或改变产品外观。';
  }
  return ORNAMENT_SHOT_CONTINUITY_RULE;
}
export const ORNAMENT_SHOT_CONTINUITY_RULE = '【镜头数量与动作收尾】全片最多4个镜头，4是绝对上限而非要拍满的目标；优先一镜到底，短片通常只需1至2个镜头。框架写明一镜到底时严格只用1个镜头。每条只保留本框架写明的主要运镜和必要的背景生活活动，不额外添加搬来搬去、原地传递、自行旋转、转向、握手、再次示意或切换场景。有终点的人物动作必须在同一镜头中完整完成，物体站稳或放稳、手撤开，才允许切换到下一个有必要的镜头；不得把动作拦腰剪断、用跳切省略中间过程，或将同一件产品换成不同外观。每个镜头只承担一个连续的动作或运镜路径，运动平稳起停；切换时场景、人物位置、产品朝向和状态自然衔接。末尾给清晰产品至少约一秒稳定展示；短时长宁可减少背景动作与镜头数量，也不压缩成半途跳动作、瞬移或突然切特写。全片有且仅有一件本款摆台，下边框与台面接触位置连续，背景人物和家具位置前后一致。';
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
  const n = Number(direction) || 0;
  const isUnmanned = n > 0 && ORNAMENT_UNMANNED_DIRECTIONS.has(n);
  const isHandOnly = n > 0 && ORNAMENT_HAND_ONLY_DIRECTIONS.has(n);
  const isBack = n > 0 && ORNAMENT_BACK_DIRECTIONS.has(n);
  const isFront = n > 0 && ornamentReferenceMode(n) === 'front';
  const wardrobe = Array.isArray(style.wardrobe) ? style.wardrobe : [];
  const index = Math.max(0, n - 1 + (Number(config.variationIndex) || 0));
  const color = wardrobe.length ? wardrobe[index % wardrobe.length] : '';
  const styleDirection = (isUnmanned || isHandOnly)
    ? String(style.direction).replace(/[；;，,。]?\s*人物[^。；;]*(?:[。；;]|$)/g, '。').replace(/。+/g, '。').trim()
    : style.direction;
  const productLock = isBack
    ? '风格只改变环境和摄影氛围，不改变本款的边框轮廓、背板纹理、底边固定件及细金属线撑件。'
    : isFront
      ? '风格只改变环境和摄影氛围，不改变本款的边框轮廓、真实尺寸及正面图案。'
      : '风格只改变环境、人物服饰和摄影氛围，不改变本款的边框、背面、固定支撑、真实尺寸及正面图案。';
  const wardrobeText = isUnmanned
    ? '本方向为纯无人静物场景，画面中严禁出现任何人物、人影或人手。'
    : isHandOnly
      ? '本方向仅允许一只手入镜，不出现人物面部、衣身或全身。'
      : `有人物时服装的款式、面料和搭配也采用同一风格${color ? `，本条服装建议主色为${color}` : ''}。${config.character ? `用户本次人物偏好：${config.character}；具体人物要求优先，未指定的服装细节按所选风格补全。` : ''}`;
  return `${SCENE_STYLE_START}\n场景风格配置：${JSON.stringify(config)}\n本条采用「${style.label}」。${isUnmanned || isHandOnly ? '环境' : '环境和服饰'}必须实际体现：${styleDirection}\n框架只固定动作顺序、物体接触关系和景别；其中书房、茶室、办公区等名称表示功能区域，不锁定中式装修或实木家具。将墙面、家具造型、陈设、配色与光线统一设计为本次所选风格，不能只在标题写风格名称而沿用上一种环境。${wardrobeText}${config.scene ? `用户本次场景偏好：${config.scene}；保留动作所需的台面和空间，在该场景内落实所选装修风格。` : ''}\n${isBack ? '' : '产品档案中的题材、红底或书法气质只决定产品图案，不能据此把所有环境改成新中式。'}${productLock}${n === 0 ? '本条不增加红布揭幕或其他框架的动作。' : ORNAMENT_RED_CLOTH_DIRECTIONS.has(n) ? '本条红布揭幕仍使用不透明红布和手持续抓持揭布的连续动作。' : '本条严格只执行当前指定方向的动作，不混入其他框架的道具或动作。'}\n${SCENE_STYLE_END}`;
}
export function ornamentScaleRules(profile, direction = 0) {
  const { widthCm, heightCm } = normalizeOrnamentSize(profile);
  const percent = (value, reference) => Number((value / reference * 100).toFixed(1));
  const standardSize = widthCm === 20 && heightCm === 20;
  const n = Number(direction) || 0;
  if (n > 0 && (ORNAMENT_UNMANNED_DIRECTIONS.has(n) || ORNAMENT_HAND_ONLY_DIRECTIONS.has(n))) {
    return `【摆台与人物真实比例】先建立正常尺寸的真实桌柜与室内空间，再放入外框宽${widthCm}厘米、高${heightCm}厘米的小型桌面摆台。摆台严格保持输入厘米尺寸与桌柜的自然比例，不缩小桌柜来迎合摆台；全过程保持同一件产品的实体大小不变，靠摄影机取景距离决定画面占比，不通过放大或缩小实物制造细节变化。${ORNAMENT_HAND_ONLY_DIRECTIONS.has(n) ? '仅允许一只正常比例的成年人手入镜完成本方向指定动作，不出现人物面部或全身。' : '本方向为纯无人静物镜头，画面中严禁出现任何人物、人影或人手。'}【/摆台与人物真实比例】`;
  }
  if (n > 0 && !ORNAMENT_MOVING_DIRECTIONS.has(n)) {
    return `【摆台与人物真实比例】先建立正常体型成年人与桌柜，再在桌柜前侧放入外框宽${widthCm}厘米、高${heightCm}厘米的小型桌面摆台。尺度参照取正常成人肩宽约40厘米、全身高约165厘米：同距离、正面且没有透视缩短时，摆台宽约为肩宽的${percent(widthCm, 40)}%，摆台高约为全身高的${percent(heightCm, 165)}%。${standardSize ? '本款20×20厘米：宽约半个成人肩宽，高约成人身高的八分之一。' : '自定义尺寸按本次输入同比例呈现。'}本方向摆台始终原位站稳在桌柜上，人物仅在指定后景或桌后自然活动，严禁人物伸手拿取、搬运或放置摆台；全过程保持同一件产品的实体大小不变，桌柜也不缩小来迎合摆台。实际厘米尺寸和真实空间比例优先于旧方案中的画面占比建议。【/摆台与人物真实比例】`;
  }
  return `【摆台与人物真实比例】先建立正常体型成年人、正常大小的双手和桌柜，再放入外框宽${widthCm}厘米、高${heightCm}厘米的小型桌面摆台。尺度参照取正常成人肩宽约40厘米、全身高约165厘米：同距离、正面且没有透视缩短时，摆台宽约为肩宽的${percent(widthCm, 40)}%，摆台高约为全身高的${percent(heightCm, 165)}%。这些是同景深的实物尺度参照，不是视频画面占比，不要求人物恰好为该身高或肩宽。${standardSize ? '本款20×20厘米：宽约半个成人肩宽，高约成人身高的八分之一；一条20厘米外框边长大致接近一只成人从手腕到中指尖的完整手长，不是一整段上半身的高度。' : '自定义尺寸按本次输入同比例呈现，不套用20×20厘米款的手长或半肩宽关系。'}\n人物搬运时摆台贴近身体腰侧，不前伸到镜头前，不靠近镜头制造近大远小；人物、双手与摆台应处于相近景深，采用自然标准透视，避免超广角夸大前景。双手只是轻扶底边和侧边，${widthCm <= 20 ? '不能把这款小摆台做成与双肩同宽的大画框。' : '框体宽度严格依照本次厘米尺寸，不按双手张开的距离猜测尺寸。'}搬运、转向、落台、撤手全过程保持同一件产品的实体大小，放到桌柜上后不能突然变大或缩小；桌柜也不缩小来迎合摆台。\n人物全景与生活全景中允许产品自然较小，靠清楚的轮廓、正面朝向、合理光线与背景区分提高辨识度，不靠增大产品。人物中景也保持相同实物比例。无人整体展示和局部特写可以通过摄影机取景让产品或局部占画面较多，产品仍是相同厘米尺寸；整件、手指、框边与台面之间的比例不能变化。人物推进特写方向仅在开场要求人物与摆台同景深，随后摄影机靠近，人物可自然退出构图；不能通过放大实物保证开场小字可读。实际厘米尺寸和同景深比例优先于正文、旧方案中的产品画面占比建议。【/摆台与人物真实比例】`;
}
export function ornamentCommonPhysicalRules(profile, direction = 0) {
  const p = normalizeOrnamentProfile(profile);
  const n = Number(direction) || 0;
  const mode = n > 0 ? ornamentReferenceMode(n) : 'all';
  const serializedProfile = mode === 'front'
    ? Object.fromEntries(Object.entries(p).filter(([key]) => !['backboardColor', 'backboardMaterial', 'backboardTexture', 'supportDescription'].includes(key)))
    : mode === 'back'
      ? Object.fromEntries(Object.entries(p).filter(([key]) => !['subject', 'colors', 'composition', 'atmosphere'].includes(key)))
      : p;
  const structureTail = mode === 'front'
    ? '本款摆台结构一体稳定，下边框直接贴合台面。正面以本款正面参考图为准，已分析的档案用于描述可见细节。'
    : mode === 'back'
      ? '主体与本款背面固定撑件保持固定连接。本方向只以本款背面实拍图为准，严禁转到正面或编造正面图案。'
      : '主体与本款支撑保持固定连接。正面、背面和侧沿分别以本款对应参考图为准，已分析的档案用于描述可见细节。';
  return `${ORNAMENT_MARKER}\n产品档案：${JSON.stringify(serializedProfile)}\n${ornamentStructureRule(n)}\n${ornamentSingleInstanceRule(n)}\n${ornamentAestheticRule(n)}\n${ornamentSizeRule(p)}\n${ornamentScaleRules(p, n)}\n${ornamentPresentationRule(n)}\n${ornamentShotContinuityRule(n)}\n${structureTail}未知真实尺寸不猜厘米数。不复制参考图的手、背景或字幕。产品不是墙贴、卷轴或独立装饰盘，不上墙、不揭膜、不卷展、不装配托架。${mode === 'back' ? '' : '图案和题字静止附着在产品上，不活化、不改字。'}摄影机运动不改变产品实体尺寸，结尾产品仍为视觉焦点。`;
}
export function ornamentPhysicalRules(profile, direction) {
  const f = ornamentFramework(direction);
  const isStatic = !ORNAMENT_MOVING_DIRECTIONS.has(f.directionNumber);
  return `${ornamentCommonPhysicalRules(profile, f.directionNumber)}${isStatic ? `\n${ORNAMENT_STATIC_RIGID_RULE}` : ''}\n框架方向：${f.directionNumber}\n固定动作框架：${f.action}${f.shotRule ? `\n【景别与构图要求】${f.shotRule}` : ''}${f.directionNumber === ORNAMENT_RED_CLOTH_DIRECTION ? `\n${ornamentRedClothRule()}` : ''}`;
}
const WAN3_ORNAMENT_RIGID_MARKER = '【千问 Wan3.0 专用·固定一体摆台刚体与单件锁定】';
export function ensureWan3OrnamentRigidLock(promptText, direction = 0) {
  const text = String(promptText || '').trim();
  if (!text || text.includes(WAN3_ORNAMENT_RIGID_MARKER)) return text;
  const n = Number(direction) || Number(text.match(/框架方向：(\d+)/)?.[1]) || 0;
  const isStatic = !ORNAMENT_MOVING_DIRECTIONS.has(n);
  const isBackView = ORNAMENT_BACK_DIRECTIONS.has(n);
  const isSingleShot = ORNAMENT_SINGLE_SHOT_DIRECTIONS.has(n);
  const isUnmanned = ORNAMENT_UNMANNED_DIRECTIONS.has(n);
  const lock = [
    '全片场景中有且仅有一件本款摆台，严禁复制出第二件、严禁两件摆台背靠背折线拼接、严禁运镜扫过或后退时凭空冒出第二件摆台。',
    isSingleShot ? '全片严格仅1个连续镜头一镜到底，严禁任何切镜、硬切或跳切。' : '',
    isUnmanned ? '本方向全程纯无人静物，画面中严禁出现任何人物、人影或人手。' : '',
    isStatic ? '本方向摆台从第0秒到最后一帧与台面刚体固定，零位移、零自转、零滑动；只允许摄影机平滑移动，摆台绝不自行旋转或大幅移动。' : '仅允许本方向写明的人物双手托持与动作，禁止无人触碰时摆台自行旋转或漂移。',
    isBackView ? '本方向第0秒起即从侧后方展示本款实拍背板、紧贴最底边下沿中央的固定件（绝不在背板正中高度）和从底边向后斜伸落台的同一件弯折细金属线撑件，全程不转到正面、不编造正面图案、不生成左右两套支架。' : ORNAMENT_ORBIT_DIRECTIONS.has(n) ? '仅摄影机绕同一件静止摆台走一次连续大弧线；正面、真实侧沿、实拍背面按顺序自然过渡，背面固定件紧贴最底边下沿中央（绝不在背板正中高度），禁止第二块板、双支架、摆台自转或镜头跳切。' : '本方向全程保持正面或不超过25度前侧视角，严禁绕到背面、严禁切到侧面露支架、严禁摆台翻转；正面下边框直接贴合台面，正面无外露支架或底座，本款为单面图案摆台绝无双面印刷。',
  ].filter(Boolean).join('');
  return `${text}\n\n${WAN3_ORNAMENT_RIGID_MARKER}\n${lock}`;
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
  if (resolvedDirection === ORNAMENT_RED_CLOTH_DIRECTION) {
    const body = text.includes('【摆件创意正文】') ? text.split('【摆件创意正文】').at(-1) : text;
    if (!/(开场|初始|第\s*0\s*秒|开始|首帧|0\s*(?:[-–—~～]|至)\s*\d+(?:\.\d+)?\s*秒).{0,40}红布.{0,35}(遮|盖)/s.test(body)) issues.push('红布揭幕方向必须开场用红布遮盖摆台');
    if (!/手/.test(body) || !/(揭开|掀开|提起|拿开|移开|拉开|揭布)/.test(body)) issues.push('红布揭幕方向必须有手揭开红布的连续动作');
    for (const clause of body.split(/[。；;，,\n]/).filter(s => !/(禁止|不得|不能|不允许|严禁)/.test(s))) {
      if (/红布.{0,12}(消失|淡出|透明化|变透明|溶解)/.test(clause)) issues.push('红布必须由手真实拿开，不得消失或透明化');
    }
  }
  return [...new Set(issues)];
}
export function ensureOrnamentPrompt(prompt, profile, direction, sceneStyleConfig) {
  const text = String(prompt || '');
  const config = sceneStyleConfig ?? sceneStyleConfigFromPrompt(text);
  const rawBody = text.includes('【摆件创意正文】') ? text.split('【摆件创意正文】').at(-1).trim() : text.trim();
  const body = rawBody.replace(/【摆台场景与服饰风格】[\s\S]*?【\/摆台场景与服饰风格】/g, '').trim();
  const styleRule = ornamentSceneStyleRules(config, direction);
  return `${ornamentPhysicalRules(profile, direction)}${styleRule ? `\n${styleRule}` : ''}\n\n【摆件创意正文】\n${body}`;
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
  return `你是短视频创意策划专家，为固定一体摆台生成${count}条可执行的带货视频创意方案，不是原样抄写动作模板。${ornamentCommonPhysicalRules(profile)}
【本轮整体风格】${style.label || ''}：${style.direction || ''}
【用户素材计划】${JSON.stringify(plan)}
【本轮变化】当前为第${variationRound + 1}轮。同一动作方向不变，但人物、服装、装修、家具组合、配色和光线应形成新的具体执行版本。
【历史避重】${JSON.stringify(previous)}
框架只固定动作机制、顺序、接触关系和景别，框架中的书房、茶室等是功能区域，不锁定新中式装修；按所选整体风格重新设计墙面、家具、灯具、软装和服装，不因产品正面是书法、佛像或红底而自动改回新中式。用户指定的场景、人物、声音和其他要求在不改变产品物理结构与动作方向的前提下落实。
${ornamentSceneStyleRules({ style: { ...style, wardrobe: [] }, scene: plan.scene, character: plan.character, variationIndex: variationRound * 3 }, 0).replace('本条不增加红布揭幕或其他框架的动作。', '红布揭幕仅用于第29、45、46号，其他方向不添加红布或其他框架的动作。')}
【本批${count}个固定动作方向，严格按顺序一一展开】
${frameworks.map(f => {
  const wardrobe = Array.isArray(style.wardrobe) ? style.wardrobe : [];
  const color = wardrobe.length ? wardrobe[(f.directionNumber - 1 + variationRound * 3) % wardrobe.length] : '';
  return `${f.directionNumber}. ${f.title}：${f.action}${f.shotRule ? `；景别：${f.shotRule}` : ''}${color ? `；若出现人物，服装主色为${color}，款式、面料按本轮风格` : ''}${f.directionNumber === ORNAMENT_RED_CLOTH_DIRECTION ? `\n${ornamentRedClothRule()}` : ''}`;
}).join('\n')}
【每条方案要求】
1. 只输出标题与一句话核心创意，不输出完整视频提示词。标题能看出动作和景别，summary只写一个具体空间与必要的1—2件背景陈设（摆台近处台面克制留白，背景静止形成纵深）、明确的柔光与低饱和配色；有人物时写服装与本方向指定的一件自然活动，无人方向不加人物。局部特写只写景别内真实可见的背景，不为了交代陈设增加全景、塞入道具或另起剧情。
2. 每条只有一个主要动作或一段摄影机运动，背景人物活动只作陪衬。全片最多4个镜头，不要求凑满；优先单镜头，短片通常1至2个，有终点的动作必须在同一镜头里做完再切，结尾稳定展示约一秒。短片时长不够时删去次要人物动作，不能压缩动作完成时间。第17、27、36、39号只展示实拍背面；第21、22、25、26号严格一镜到底，只让摄影机沿一条大弧线绕同一件摆台，连续经过正面、侧沿、背面；其他方向只展示正面及小角度前侧。全片一个地点、一件摆台、一组人物，不新增剧情、跳切、转面或其他框架动作。
3. 有人物搬运时在腰侧自然托扶，落台后撤手，不双手持框在胸前静止摆拍；始终按本次厘米尺寸与正常成人建立比例，不按画面占比放大。产品材质、结构和正面图案保持本次档案，场景中的木材、石材和织物不移植到产品上。
4. 第29号如在本批，保持开场不透明红布遮盖、手持续抓持向上侧揭布、摆台原位不动、结尾完整展示的动作，只按风格改变环境和服装。无人方向与局部特写继续保持各自景别。
5. 严格只输出合法JSON数组，按上述顺序恰好${count}项，每项包含title、summary；不输出解释或markdown。不得混入挂画或贴画的尺寸、安装或卷展规则。`;
}
export function buildOrnamentVideoRequest(profile, idea, context, style) {
  const f = ornamentFramework(idea.directionNumber); const range = ornamentDuration(idea.durationMin || context.durationMin, idea.durationMax || context.durationMax);
  const isRedCloth = ORNAMENT_RED_CLOTH_DIRECTIONS.has(f.directionNumber);
  const isSingleShot = ORNAMENT_SINGLE_SHOT_DIRECTIONS.has(f.directionNumber);
  const isUnmanned = ORNAMENT_UNMANNED_DIRECTIONS.has(f.directionNumber);
  const shotPolicy = isSingleShot
    ? '本方向严格一镜到底，全片只能有1个连续镜头，严禁任何切镜、硬切、跳切或切换机位角度；从第一帧直接拍摄本方向指定的静态摆台与唯一一段平稳运镜，末尾稳定展示至少约一秒。'
    : `根据最终选择的总时长分配镜头：4至8秒优先1个连续镜头，严禁为了凑画面硬切到侧面或背面；9至11秒最多2至3个；12至15秒最多4个，不为凑数量添加镜头。仅在前一镜头的动作完整结束、产品站稳、手撤离之后才允许有必要的切换。若${range.durationMin}至${range.durationMax}秒不足以完成背景人物动作和运镜，只保留本方向核心动作，省去次要活动与切镜，严禁动作未完成就跳转。末尾稳定展示至少约一秒。`;
  return `输出可直接生成视频的中文完整提示词。${ornamentPhysicalRules(profile, f.directionNumber)}\n【已按风格展开的创意方案】标题：${idea.title || f.title}；核心创意：${idea.summary || f.action}\n继承方案中具体的空间布局、家具陈设、${isUnmanned ? '配色和光线' : '人物服装、配色和光线'}；仅执行本方向的动作，不继承摘要里的其他动作。当前固定动作、景别与运镜规则优先于旧方案冲突描述；产品结构与实际厘米尺寸要求优先，方案仅决定这些约束内的具体执行。${ORNAMENT_BACK_DIRECTIONS.has(f.directionNumber) ? '本方向第0秒起即从侧后方展示本款实拍背板、紧贴最底边下沿中央的固定件（绝不在背板正中高度）与从底边向后斜伸落台的一件弯折细金属线撑件，全片不转到正面、不编造正面图案、不生成两套支架或第二块板。' : ORNAMENT_ORBIT_DIRECTIONS.has(f.directionNumber) ? '本方向正面、真实侧沿、实拍背面必须属于同一件始终静止的摆台，背面固定件紧贴最底边下沿中央（绝不在背板正中高度）；只有摄影机按固定方向走一条连续约150度大弧线，不倒转、不跳切、不增加人物活动。' : '本方向为正面或前侧视角，正面下边框直接贴合台面，严禁凭空添加底座或前托脚；摄影机不绕到背面、不切到侧面，摆台不自行旋转。'}\n用户计划：${JSON.stringify(context)}\n${Number(context.elementVariationIndex) > 0 ? `【换元素】相对上一版本更换${isUnmanned ? '家具组合和空间配色' : '人物服装、家具组合和空间配色'}，固定方向、所选风格及产品物理信息保持一致。` : ''}${context.previousPrompt || context.avoidElements?.length ? '历史提示词和avoidElements只供避重，不继承其中的旧风格、动作或尺寸。' : ''}\n${ornamentSceneStyleRules({ style, scene: context.scene, character: isUnmanned ? '' : context.character, variationIndex: context.elementVariationIndex }, f.directionNumber)}\n风格中的木材、石材、织物和配色仅用于场景${isUnmanned ? '' : '与服装'}，不能改变本款产品结构与材质。全片只在一个地点拍摄唯一一件摆台，不换景。${shotPolicy}${isRedCloth ? '红布揭幕必须从遮盖开场，手抓布角连续揭开，布移到侧外，最后完整展示，不追加其他动作。' : f.directionNumber === 49 ? '仅允许一只手指尖轻划表面，不增加其他人物动作。' : isUnmanned ? '本方向全程纯无人静物，严禁出现任何人物、人影或人手。' : '有人物的场景镜头不临时增加触碰产品的手。'}严禁采纳摘要或用户计划中的拆架、盘面分离动作。以“总时长：X秒”结尾，X在所选时长范围内。`;
}
