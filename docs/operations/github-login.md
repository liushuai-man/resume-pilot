# GitHub 登录配置与排查

已有 OAuth App 时，在 [GitHub 开发者设置](https://github.com/settings/developers) 打开对应应用，核对 Client ID 和回调地址。没有应用时按 [GitHub 注册说明](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) 创建 OAuth App。建议开发和生产使用独立应用。无需开启 Device Flow。

| 设置 | 本地开发 | ECS 同源部署示例 |
| --- | --- | --- |
| 配置文件 | 仓库根目录 `.env` | 服务器 `~/resume-pilot/.env.production` |
| Homepage URL、`FRONTEND_URL`、`CORS_ORIGIN` | `http://localhost:5173` | `https://resume.example.com` |
| Authorization callback URL、`GITHUB_REDIRECT_URI` | `http://localhost:3001/api/auth/github/callback` | `https://resume.example.com/api/auth/github/callback` |
| `COOKIE_SECURE` | `false` | `true` |

1. 线上把示例域名替换为真实公网域名。回调由浏览器访问，经过网关转发到后端，不能填容器名或内部端口 4000。本地变更端口时同步调整 GitHub 和环境文件，避免混用 localhost 与 127.0.0.1。
2. 把应用的 Client ID 和 Client Secret 分别写入 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`。密钥丢失时在对应应用生成新密钥，更新使用它的服务并验证后再撤销旧密钥。不要放入 `VITE_*`、聊天、日志或版本库。仅使用游客功能时两项留空。
3. 已安装后端依赖的源码目录下运行 `pnpm check:github`。加 `--production` 检查根目录的 `.env.production`。命令只检查文件，不合并进程变量，不联网，也无法确认密钥是否有效或 GitHub 后台是否匹配。游客配置会报告缺项并返回非零，服务仍可启动。
4. 本地重启后端，线上按[部署流程](./deployment.md)用新环境文件重新创建后端容器。仅重启旧容器不会更新环境变量。仅有镜像的服务器可直接做下方浏览器验证，无需下载线上密钥。

## 验证和排查

在前端选择「使用 GitHub 登录」。应跳到 GitHub，授权后回到应用，刷新仍显示登录账号。取消授权应回到登录页。不要分享带有授权码的回调链接。

- `oauth_unavailable` 表示后端未启用登录。检查两个凭据、回调和前端地址，以及启动日志。已有根目录 `.env` 不会被 setup 覆盖。
- GitHub 提示回调不匹配时，核对当前 Client ID 所属应用的 Authorization callback URL 和 `GITHUB_REDIRECT_URI`，包括协议、端口和路径。
- `auth_failed` 时检查密钥是否属于同一应用、后端能否连接 github.com 和 api.github.com，以及数据库是否可用。
- 授权成功却未保持登录时，检查回调响应的 Cookie 是否被浏览器拒绝、后续 `/api/auth/me` 是否携带 Cookie，以及公网 HTTPS 和代理设置。
