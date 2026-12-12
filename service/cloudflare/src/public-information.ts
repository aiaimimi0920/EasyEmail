// Public documents are static. Never interpolate a request, an account or a deployment secret.
const connections = '<a href="https://myaccount.google.com/connections" rel="noreferrer">Google 账号的第三方连接</a>';
const support = '<a href="mailto:support@aiaimimi.com">support@aiaimimi.com</a>';
const privacyContact = '<a href="mailto:privacy@aiaimimi.com">privacy@aiaimimi.com</a>';
const about = `
  <p>NeuroMail 是一款网页邮件客户端。你可以将多个已有邮箱接入同一个聚合收件箱，搜索往来邮件、阅读订阅、整理标记，并用选定的邮箱回复。</p>
  <h2>从你的第一个邮箱开始</h2>
  <p>用 NAccount 登录本站，在「我的邮箱」选择「添加邮箱」，输入地址。连接 Gmail 或 Google Workspace 时，在 Google 页面选择同一地址并确认授权。测试期间仅获准用户可使用 OAuth。若你的 Google 账号支持，也可主动选择应用专用密码接入普通邮箱。不要输入 Google 登录密码。</p>
  <h2>为什么需要 Gmail 权限？</h2>
  <p>我们用 IMAP 同步邮件，用 SMTP 发信。Google 为这两种协议提供统一的 Gmail 完整权限，包含读取、撰写、发送、修改和永久删除邮件。我们不申请云盘或 Google 通讯录权限。开启收件不等于开启发信。</p>
  <h2>由你决定何时同步</h2>
  <p>连接后手动同步，或为支持的 Agent 邮箱单独启用自动收件。服务器保存同步副本，以便跨设备阅读。你可以在邮箱设置断开连接、在 Google 撤销权限，并在「账号安全」中申请清理副本。</p>`;

const privacy = `
  <p>本政策说明 NeuroMail 网页邮箱如何使用你的信息。NAccount 用于登录本站；连接 Gmail 是另外一次自愿授权，不会把你的 Google 账号用作本站登录账号。</p>
  <h2>收集什么，为什么</h2>
  <p>我们用 NAccount 提供的身份标识建立账号和会话。为识别邮箱、核对授权与持续收发，我们处理邮箱地址、服务器设置及 OAuth 令牌。我们不向你索取 Google 登录密码。</p>
  <p>Gmail 的 IMAP/SMTP 要求 <code>https://mail.google.com/</code> 完整邮件权限，包含读取、撰写、发送、修改和永久删除。不请求 Google 云盘或通讯录权限。发信和 Agent 自动化需要单独配置。</p>
  <p>若你改选应用专用密码，本站会加密保存你为收件或发信提供的凭据，只用于连接 Gmail 邮件服务器。这种密码本身没有 OAuth 权限范围选择，请勿重复用于其他应用。</p>
  <p>同步后，服务器可保存发件人、收件人、主题、正文、附件、原始邮件和索引，用于聚合阅读、搜索、订阅、分类、下载和回复。草稿、发送记录及 Agent 任务用于你选择的功能。操作时间、状态、请求标识及必要的安全记录用于防滥用和排查故障。</p>
  <h2>数据流向与安全</h2>
  <p>浏览器通过 HTTPS 访问服务。我们使用 Cloudflare Workers 处理请求，使用 D1 和 R2 存储业务记录、邮件和备份，使用应用密钥加密保存邮箱凭据，使用 TLS 连接 Gmail。服务器需要处理邮件内容，这不是端到端加密。</p>
  <p>我们只为提供你选择的功能向相关服务传递必要信息，包括身份服务、邮箱提供商、托管基础设施及你指定的收件人。请谨慎授予 API Key 权限。打开外部链接或允许加载远程图片，可能让对方知道你的网络地址和访问时间。</p>
  <h2>Google 数据与 Limited Use</h2>
  <p>NeuroMail 对从 Google API 获得的信息的使用和向其他应用的传输，遵循 <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noreferrer">Google API Services User Data Policy</a> 中的 Limited Use 要求及 <a href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy" rel="noreferrer">Google Workspace 用户数据政策</a>。我们不出售 Google 用户数据，不用于广告、信用评估或训练、改进通用 AI 模型。</p>
  <p>工作人员不得随意阅读邮件。人工访问限于你明确同意查看的特定内容、必要的安全调查或履行法律义务。</p>
  <h2>AI 与翻译</h2>
  <p>阅读、同步不会自动把邮件发给外部模型。外部摘要、回复起草、润色和翻译默认禁止外发。只有站点审核接收端且你在操作时确认，才会按功能把正文片段、草稿或选中的主题交给所示服务处理。自动脱敏并不能消除全部风险。拒绝不影响正常收发。</p>
  <h2 id="removal">保留、撤销与删除</h2>
  <p>为持续提供邮箱功能，已同步副本会保留到按站点保留策略清理或完成删除处理。未设置期限时不会仅因时间经过而自动删除。退出登录、移除邮箱、撤销授权都不等于清除全部数据。</p>
  <ol><li>在「普通邮箱」或「Agent 邮箱」打开对应账号的 Google 授权，选择本地断开。本站会停用该连接并清除本地授权凭据，已缓存的邮件仍可能可读。</li>
  <li>到${connections}，选择对应应用并移除授权。这可能影响同一 Google 账号在本应用中的其他连接。若使用应用专用密码，请移除本站的邮箱连接，并到 <a href="https://myaccount.google.com/apppasswords" rel="noreferrer">Google 应用专用密码</a>撤销收件及发信所用的密码。</li>
  <li>进入「账号安全 → 邮件数据与隐私」提交 Google 邮件数据清理申请，查看进度和结案记录。申请覆盖当前本站账号下所有 Google 邮箱，提交并不立即删除。我们需核对范围、缓存和附件，以及相关草稿、发送及任务记录。不会因此删除 Google 服务器上的原件。</li></ol>
  <p>受理前可撤回；受理后如需变更，请联系隐私团队。我们记录申请编号、相关账号标识、处理时间和结果，以便核查。受理或登记不代表完成清理。清理结果需由另一位管理员人工复核，仅反映核查时的在线数据。结案后可再次申请；24 小时内已结案 5 次时请稍后再试或直接联系隐私团队。</p>
  <p>因安全、审计或法律义务需要而保留的必要记录，以及尚未完成轮替的受限备份，可能晚于在线数据清除。已送达收件人的邮件和你自行下载的副本不在本站控制之内。</p>
  <h2>联系与权利</h2>
  <p>如需访问、更正或申请删除数据及账号，请联系 ${privacyContact}。登录或使用问题请联系 ${support}。只提供辨识请求所必需的信息，不要发送密码、密钥或邮件正文。政策变更将更新本页，新增用途需要时将另行征得同意。</p>`;

const terms = `
  <p>NeuroMail 提供网页收件、整理、写信和可选的自动化功能。使用服务前请阅读<a href="/privacy">隐私政策</a>，并确认你有权接入和处理相关邮箱。</p>
  <h2>账号与授权</h2>
  <p>请妥善保管登录会话及 API Key，只连接自己拥有或获授权管理的邮箱。接入第三方邮箱还须遵守其服务条款及组织管理员的限制。不要将密码或验证码交给他人。</p>
  <h2>合理使用</h2>
  <p>不得滥发邮件、冒充他人、实施钓鱼、绕过使用限制或侵犯他人隐私。请核对收件人、附件和自动化规则。已投递的邮件通常无法撤回。对危害服务或他人安全的操作，我们可能限制访问。</p>
  <h2>可用性和退出</h2>
  <p>服务处于测试阶段，第三方限制、授权过期和维护可能中断同步或发送。请保留重要邮件的独立备份。你可以停止使用服务，按<a href="/privacy#removal">数据管理说明</a>断开邮箱、撤销授权或申请清理数据。</p>
  <h2>联系</h2><p>如有疑问或需要协助，请写信至 ${support}。本条款不限制适用法律赋予你的权利。</p>`;

export function publicInformation(path: string, method: string): Response | null {
  const document = path === "/about" ? ["在一个收件箱读完来信", about]
    : path === "/privacy" ? ["隐私政策", privacy] : path === "/terms" ? ["服务条款", terms] : null;
  if (!document) return null;
  if (!["GET", "HEAD"].includes(method)) return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const [title, content] = document;
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · NeuroMail</title>
    <link rel="stylesheet" href="/assets/app.css"></head>
    <body class="nm-document"><header><a href="/about">NeuroMail</a><a href="/app">进入邮箱 →</a></header>
    <main><h1>${title}</h1>${path === "/about" ? "" : `<small>更新日期 · 2026 年 12 月 ${path === "/privacy" ? 13 : 12} 日</small>`}${content}</main>
    <footer><a href="/about">产品介绍</a><a href="/privacy">隐私政策</a><a href="/terms">服务条款</a>${support}${privacyContact}</footer></body></html>`;
  return new Response(method === "HEAD" ? null : html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
