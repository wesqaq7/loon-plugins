// 中国电信营业厅去开屏 — queryMiniList 响应改写（Loon http-response 脚本）
//
// 依据（2026-12-25 抓包，第 4 轮）：
// - 开屏每次冷启动都出现，用户清缓存后仍在，说明是实时下发，不是缓存。
// - img.189.cn 全是 App 界面小图标；w.189.cn 的 42 张图已全部下载看过，
//   都是首页轮播/横幅用的小图与方形图（最大 1080x720），没有一张竖版全屏图——
//   开屏图不在这两个站。
// - 冷启动时间线：appgoadhd 广告网关拉完配置后，capp.189.cn 紧接着下载一个
//   约 113KB 的文件。capp.189.cn 走 MITM 后看到的真实接口：
//   POST https://capp.189.cn:443/mobile/pa/queryMiniList（响应约 106KB 的 JSON，
//   推测是首页 mini 条目列表，开屏很可能是其中一条）。
// - loon_request_get 不返回响应体，没人见过 queryMiniList 的真实 JSON 结构，
//   所以本脚本不能假设字段名，只能用通用开屏标记做关键词过滤；可能不生效，
//   生效与否靠真机验证。
//
// 判定条件（只用通用开屏标记，不写死当前活动文案）：
// - 对象任一键名命中 /splash/i（如 isSplash、splashType、showSplash 等）；
// - 对象任一字符串值命中 /splash|开屏|启动页/i；
// - type / position 类字段的值命中 splash / startup / open_screen /
//   launch_screen / boot_screen / 开屏 / 启动页 之类的开屏含义。
// 其他条目、分页、结构原样保留；任何异常（解析失败、结构不符、无匹配）都原样
// 返回，绝不断掉首页。
//
// 安全边界：只改 POST capp.189.cn/mobile/pa/queryMiniList 这一条接口的响应；
// 不碰 queryApiTicket（那是取票据的接口，与开屏无关）；不读取、不记录、不上传
// 任何内容；不引用任何请求头字段（请求头里有用户会话 token）。

var SPLASH_KEY = /splash/i;
var SPLASH_TEXT = /splash|开屏|启动页/i;
var SPLASH_TYPE_KEY = /^(type|position|pos|place|location|scene|scenetype|displaytype|showtype|moduletype|itemtype|category|kind|style|page|pagetype|viewtype)$/i;
var SPLASH_TYPE_VALUE = /splash|startup|start_up|open_?screen|launch_?screen|boot_?screen|开屏|启动页/i;

// 一个对象是不是疑似开屏条目（只看它自身的键和字符串值，不递归）。
// 数组不算条目，避免把字符串数组整个删掉。
// 注意：键名命中 /splash/i 时，只有值是真值标量才算——isSplash、splashType、
// showSplash 这类标记描述的是对象本身；值是对象时，说明这个键装的是开屏
// 内容、对象本身只是容器（如 data 里有个 splash 键），容器不能删，要递归
// 进去只删那个子键，否则会把整个 data（含正常条目）一起删掉。
function isSplashItem(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  var keys = Object.keys(v);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var val = v[k];
    if (SPLASH_KEY.test(k) && val && typeof val !== 'object') return true;
    if (typeof val === 'string') {
      if (SPLASH_TEXT.test(val)) return true;
      if (SPLASH_TYPE_KEY.test(k) && SPLASH_TYPE_VALUE.test(val)) return true;
    }
  }
  return false;
}

// 递归遍历整棵树：数组里删掉疑似开屏的元素；对象里删掉疑似开屏的子对象，
// 或键名本身就是 splash 的子键（如 splash、splashConfig——那就是开屏内容）。
// 根对象本身不删；只删条目，不加字段、不改顺序、不动其他结构。
function stripSplash(node) {
  if (!node || typeof node !== 'object') return;
  var i, k, val;
  if (Array.isArray(node)) {
    for (i = node.length - 1; i >= 0; i--) {
      if (isSplashItem(node[i])) {
        node.splice(i, 1);
      } else {
        stripSplash(node[i]);
      }
    }
    return;
  }
  var keys = Object.keys(node);
  for (var j = 0; j < keys.length; j++) {
    k = keys[j];
    val = node[k];
    if (val && typeof val === 'object') {
      if (Array.isArray(val)) {
        stripSplash(val);
      } else if (SPLASH_KEY.test(k) || isSplashItem(val)) {
        delete node[k];
      } else {
        stripSplash(val);
      }
    }
  }
}

var url = $request.url;
var body = $response.body;
try {
  // 只处理 queryMiniList；其他接口（包括 queryApiTicket）原样放行。
  if (body && url.indexOf('/mobile/pa/queryMiniList') !== -1) {
    var obj = JSON.parse(body);
    stripSplash(obj);
    body = JSON.stringify(obj);
  }
  $done({body: body});
} catch (e) {
  $done({body: $response.body});
}
