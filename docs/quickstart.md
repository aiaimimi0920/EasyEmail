# 选择本地运行方式

要改在线收件箱，请直接使用[Web 首次启动步骤](../README.md#本地启动)。下面是独立组件的开发入口，命令均从仓库根执行，不需要全部运行。

## 独立 Node 服务

先读[运行配置解析](../service/base/src/runtime/config.ts)，确认监听地址、数据目录和外部服务配置指向测试环境。需要本地操作员配置时参考 [config.example.yaml](../config.example.yaml)，不要覆盖已有 `config.yaml`。

```powershell
npm --prefix service/base ci
npm --prefix service/base run build
npm --prefix service/base start
```

开发时可用 `npm --prefix service/base run dev` 直接运行 TypeScript 入口。调接口看 [HTTP API](http-api.md)，构建容器看[镜像说明](build-service-base-image.md)。

## 桌面端

先安装 `service/base` 依赖，再执行：

```powershell
npm --prefix apps/desktop ci
npm --prefix apps/desktop run dev
```

`dev` 只启动 Vite 页面，不验证原生凭据桥、内置服务或安装包。完整检查见 [desktop 的 verify 脚本](../apps/desktop/package.json)与[内置服务说明](ui-bundled-runtime.md)，需要 Rust 和原生构建环境。

## TypeScript 客户端和用户脚本

```powershell
npm --prefix clients/typescript ci
npm --prefix clients/typescript test
```

客户端测试先编译再运行 Node 测试。用户脚本单独[生成和安装](build-userscript.md)，不是 Cloudflare Web 的浏览器扩展依赖。
