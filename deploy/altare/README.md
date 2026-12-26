# 在 Altare 上运行中文跑团服务

使用一个 Docker App，HTTPS 由平台提供。无需 Caddy，也不用申请额外端口。

## 从 GitHub 构建

推送到 `WhiteYin/open-game-master-zh` 的 `main` 分支后，[Altare image](https://github.com/WhiteYin/open-game-master-zh/actions/workflows/altare-image.yml) 会在 GitHub 上构建 `linux/amd64` 镜像。也可以打开该页面，选择 **Run workflow → main** 重新构建。

工作流在 GitHub 的 Ubuntu 运行器上编译当前提交的源码，使用项目 Dockerfile 指定的 Node.js 版本。Docker 同时准备运行环境，编译完成后再打包程序和启动脚本。工作流使用 GitHub 临时令牌发布到[公开镜像包](https://github.com/users/WhiteYin/packages/container/package/ogm-zh-altare-ci)，然后匿名拉取并核对提交号。不需要在仓库里设置 DeepSeek 密钥、Altare 令牌或数据库密钥。连续推送时，新的自动构建会取消尚未完成的旧自动构建。

自动打包跳过冒烟测试。需要验证存档升级时，手动运行 **Altare image** 并勾选「额外测试中文模型和存档持久化」。这会在发布前离线加载中文模型，用同一临时卷启动两次，检查健康接口、数据库密钥和持久化文件。**Linux smoke** 和 **Windows smoke** 也只在各自页面手动运行。

### 构建缓存

GitHub Actions 分开缓存依赖和编译结果。首次运行或缓存被淘汰后会自动重新生成。

- `altare-deps-` 缓存 Linux 运行器安装的依赖。依赖清单、锁文件、Node.js 版本或安装脚本变化时，重新执行 `npm ci`。
- `altare-next-turbo-` 缓存 `.next/cache`。不同提交可以复用相同工具链和配置下的 Turbopack 和 TypeScript 增量编译结果。每次构建仍执行 `next build --turbopack` 和类型检查。更新锁文件、Node.js、`next.config.ts` 或 `tsconfig.json` 后，首次构建需要重新生成编译缓存。
- Altare 的所有路由共用一个服务目录。只需在 `/api/health` 的文件清单中加入一次共享依赖。打包前会检查数据库、语音、嵌入模型和图片处理所需的运行文件。
- 发布前会核对静态资源、模型、规则库、源码和脚本的内容。未变化的目录沿用上次的文件时间，便于 GHCR 复用已上传的镜像层。
- CI 将服务端生成的 JavaScript 分成四层，让 Docker 并行压缩和上传。镜像内的路径保持不变，发布前逐文件校验 SHA-256。本地 Compose 仍使用完整的服务目录。

可在 [Actions 缓存列表](https://github.com/WhiteYin/open-game-master-zh/actions/caches) 查看缓存大小。排查缓存问题时，只清除相关前缀的条目，再手动构建。编译使用 `git archive` 导出的源码，提交号由 Actions 传入。`.git` 和构建缓存不进入发布镜像或 Altare 存档目录。本地 Compose 仍可独立构建。

## 在 Altare 开启自动更新

每次构建都会生成独立版本，格式为 `main-运行序号.尝试次数-提交号前12位`。只有推送至 `main` 的首次构建成功，独立版本通过匿名拉取和提交号校验，并且发布时仍是分支最新提交，才会把同一份镜像标记为 `latest`。发布任务串行执行，再匿名拉取 `latest` 核对镜像摘要。手动构建和重跑仅发布独立版本。如需自动发布修复，请向 `main` 推送新提交。

1. 确认 [Actions](https://github.com/WhiteYin/open-game-master-zh/actions/workflows/altare-image.yml) 运行摘要显示 **latest 已更新并通过匿名拉取校验**。记下当前版本，在空闲时备份整个 `/persist`，包括 `data/.db-key`。使用环境变量提供数据库密钥时保留原值。
2. 打开现有 Docker App 的 **Settings → Image**，填写 `ghcr.io/whiteyin/ogm-zh-altare-ci:latest`，关闭 **Private registry**，开启 **Update automatically**。
3. 保留端口 `3005`、数据目录 `/persist`、原有启动命令和环境变量。保存会重新部署，更新期间会短暂离线。检查 `/api/health` 和已有战役。

[Altare 每 15 分钟检查一次标签](https://docs.altare.gg/apps/docker)，发现变化会重新部署。工作流仅向 GHCR 发布镜像，应用设置由你在 Altare 管理。开团期间如需避免中断，可先关闭自动更新。

## 固定版本或回滚

1. 在成功的 **Altare image** 运行摘要中复制完整镜像地址。标签包含运行序号、重试次数和提交号，每次构建都会生成新标签。工作流不会覆盖旧标签，也不会调用 Altare。
2. 选择空闲时间，记下当前镜像地址，备份整个 `/persist`，包括 `data/.db-key`。如果通过环境变量提供数据库密钥，请保留原值。更新会短暂停服。
3. 打开现有 Docker App 的 **Settings → Image**，保持 **Update automatically** 关闭。将镜像地址换成复制的 `ghcr.io/whiteyin/ogm-zh-altare-ci:...` 完整版本，关闭 **Private registry**。沿用端口 `3005`、数据目录 `/persist`、启动命令和环境变量。若回退到旧私有镜像包 `ogm-zh-altare`，还需恢复私有仓库登录。
4. 确认应用启动后，检查 `/api/health` 返回 200，并登录确认角色、战役和上传文件仍在。若意外进入首次设置向导，请先检查数据目录和密钥。需要回退时，使用旧镜像和升级前对应的备份。

## 可选的本地构建

在项目根目录执行。需要本机已有中文离线包中的 `ogm-zh:local` 镜像。
如果还没有，可在解开离线包后运行 `docker load -i ogm-zh-image.tar`。

```sh
docker build --network=none --pull=false -t ogm-zh:altare ./deploy/altare
node deploy/altare/smoke.mjs
```

测试在断网容器内运行，使用独立的临时卷。它检查两次启动、数据库密钥和文件保留。

## 创建应用

使用上面工作流生成的完整镜像地址。如采用本地构建，请先将镜像推送到自己的私有镜像仓库并确认可见性。
按 [Altare Docker Apps 文档](https://docs.altare.gg/apps/docker) 在 Apps → New app → Docker image 中配置。

| 字段 | 建议值 |
| --- | --- |
| Image | 已上传的完整镜像地址，建议固定版本标签 |
| Private registry | 公开的 CI 镜像关闭此项。仅使用私有镜像时开启 |
| Port | `3005` |
| Data folder | `/persist`，首次启动前填好 |
| Start command | 留空，沿用镜像入口 |
| Update automatically | 先关闭 |
| 位置 | 有空位时优先测试新加坡 |
| 资源 | 4096 MiB 内存，125% CPU，15 GiB 磁盘 |

打开平台分配的 HTTPS 地址，在末尾加上 `/api/health`，分别用电脑和手机检查。
域名确定后，可以在 Variables 中将 `APP_PUBLIC_URL` 设为带 https 的完整站点地址。
首次设置代码在应用日志里，仅复制代码到 HTTPS 页面。请勿分享日志或把令牌发到聊天中。
在向导中填写 DeepSeek 密钥。模型调用由 DeepSeek 单独计费。

更新前备份整个 `/persist`，特别是隐藏文件 `data/.db-key`。
数据库、上传、图片、音频和语音模型分别保存在这个目录的子目录中。
如果日志显示权限错误，先确认该目录允许镜像内的 node 用户写入。
在手机访问和存档恢复验证通过之前，保留原服务器和原域名解析。
