# Cloudflare 测试怎么选

工作目录为 `service/cloudflare`。先按[首次启动](../README.md#本地启动)安装依赖。测试使用源码树外、可写的独立目录；浏览器组使用 `playwright-core`，需要本机浏览器。以下 PowerShell 示例使用本机临时目录，若环境有专用临时根目录请替换 `$env:TEMP`。

```powershell
$env:EASYEMAIL_TEST_ROOT = Join-Path $env:TEMP ("easyemail-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:EASYEMAIL_TEST_ROOT | Out-Null
$env:EASYEMAIL_CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run typecheck
npm run build
```

| 改动 | 命令 | 验证对象 |
| --- | --- | --- |
| 路由、存储、邮件协议 | `npm test` | `runtime`，不是所有分组 |
| Web 状态、布局、操作 | `npm run test:web` | `web`，包含浏览器用例 |
| 发布输入及产物 | `npm run test:release` | `release`，不执行生产发布 |
| 上游兼容 | `npm run test:upstream` | `upstream`，另检查上游依赖 |
| 运行时兼容 | `npm run test:portability` | `portability`，运行器启用 VM 模块 |

[运行器](../service/cloudflare/scripts/run-tests.mjs)在启动前核对[分组清单](../service/cloudflare/scripts/test-groups.json)与 `tests/*.test.mjs`。新增文件必须归组。组内按单并发执行；`--list` 只核清单，不代表通过测试。

```powershell
node scripts/run-tests.mjs runtime --list
node --test --test-concurrency=1 tests/normal-flags-view.test.mjs tests/normal-mutation-view.test.mjs
```

定向回归只覆盖列出的文件。涉及本地打包、双库或备份时，还要从仓库根执行 [SBA 合同测试](../.sba/README.md)。本地替身不证明第三方授权、真实邮件投递或生产升级成功。
