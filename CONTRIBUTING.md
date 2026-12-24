# 参与 EasyEmail 开发

先读[工程规范](docs/DEVELOPMENT_STANDARD.md)与[仓库约定](AGENTS.md)，再用[架构图](docs/architecture.md)确认改动落在哪个运行环境。只调试浏览器端时按 [Web 快速开始](README.md#本地启动)安装，不必搭建桌面打包环境。

## 修改前

1. 用 `git status -sb` 确认工作区；从实际构建入口核对调用方。测试夹具、迁移、动态加载的页面和发布脚本未必进入生产包。
2. 在仓库根运行 `node scripts/effective-code-lines.mjs --mode report`。新文件围绕单一职责，通常不超过 500 有效行。例外和存量规则见工程规范。
3. 修复缺陷先补复现；修改协议时同时覆盖权限、重复请求、并发和失败恢复。测试只使用隔离数据。

## 提交前

按[开发流程](docs/development-workflow.md)运行受影响组件的测试与构建，在仓库根执行：

```powershell
node --test scripts/tests/effective-code-lines.test.mjs scripts/tests/validation-scope.test.mjs
node scripts/verify-docs-fast.mjs
git diff --check
```

`verify-docs-fast` 包含 `ratchet` 行数检查，不替代应用测试。涉及发布合同还需执行 `python scripts/validate-release-contract.py`。提交说明应写明用户可见变化、实际运行的检查和未覆盖的环境。不要附带 `.dev.vars`、真实邮件、账号标识、访问令牌或备份。

