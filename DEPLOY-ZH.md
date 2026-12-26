# Open Game Master 中文版部署

使用一台装有 Docker Engine 和 Docker Compose v2 的 Linux 服务器。预构建包面向 **Linux x86_64**。游戏使用 DeepSeek 官方 API，中文记忆检索在 CPU 上运行。应用默认只监听服务器回环地址的 3005 端口。

首次部署会创建独立的数据卷和数据库密钥。包内没有原电脑上的账号、存档、上传文件、数据库密钥或 DeepSeek 密钥。同一台机器重复运行脚本会沿用 `ogm-zh` 项目的数据卷。

## 1. 上传、解压并启动

把压缩包上传到服务器，在压缩包所在目录执行。预构建包无需在服务器编译，首次解压、导入时建议留出至少 5 GB 可用空间。

```sh
mkdir -p ogm-zh
tar -xzf open-game-master-zh-linux-amd64.tar.gz -C ogm-zh
cd ogm-zh
sh deploy.sh
```

**仅自己使用**时，在自己的电脑上另开终端建立 SSH 隧道，把用户名和地址换成服务器的实际值。

```sh
ssh -N -L 3005:127.0.0.1:3005 user@server
```

保持终端开启，在浏览器访问 <http://127.0.0.1:3005>。无需对公网开放 3005。

**和朋友联网**时，先把域名解析到服务器，确保 TCP 80 和 443 可用，且未被其他服务占用。启动命令可直接带域名。Caddy 自动申请 HTTPS 证书，首次签发需要可用的公网 DNS 和网络。

```sh
sh deploy.sh play.example.com
```

将示例域名换成自己的，访问对应的 HTTPS 地址。脚本把域名保存在当前目录的 `.ogm-domain`，后续运行沿用。已有反向代理时只运行无域名命令，让现有代理转发到 `127.0.0.1:3005`，传递 Host 和 X-Forwarded-Proto，关闭响应缓冲并允许 SSE 长连接。请用 HTTPS 或 SSH 隧道输入密钥。

## 2. 首次设置

在服务器的部署目录查看一次性设置链接，勿公开日志。使用域名时只复制 `?setup=` 后的代码，粘贴到网页的「设置代码」栏。

```sh
docker compose -f compose.zh.yaml logs game | grep '?setup=' | tail -1
```

1. 创建首个管理员账号，确认服务器语言为简体中文。
2. 在「讲述者」中确认提供商为 DeepSeek，粘贴自己的官方 API Key，检查密钥并选择支持工具调用的 Flash 模型。服务器须能通过 HTTPS 访问 `api.deepseek.com`。验证和游戏中的模型调用可能产生费用。
3. 按需配置图片和语音。默认未映射实时语音媒体端口。保留邀请注册可以限制谁能使用服务器上的付费密钥。
4. 创建新战役，确认跑团语言为简体中文。此版对官方 DeepSeek Chat Completions 请求关闭思考，其他提供商沿用原逻辑。

## 3. 日常维护

```sh
docker compose -f compose.zh.yaml --profile https ps
curl -fsS http://127.0.0.1:3005/api/health
docker compose -f compose.zh.yaml logs --tail 100 game
docker compose -f compose.zh.yaml restart game
docker compose -f compose.zh.yaml --profile https down
```

停止后重新运行 `sh deploy.sh` 即可。不要使用 `down -v`，它会删除数据卷。游戏单实例运行，不能让两个进程同时写入同一存档。管理员面板可创建备份，数据库加密密钥在容器的 `/app/data/.db-key`，请另存到安全位置。

更新前备份数据。将新版解压到干净目录，重新运行相同的启动命令，使用相同的域名。部署包使用固定项目名 `ogm-zh`。不要直接拉取上游镜像覆盖本地定制。

## 4. 从源码构建

如使用 `open-game-master-zh-source.tar.gz`，把第一步中的文件名换成源码包名称，在独立目录解压并运行相同命令。仅有源码时，脚本会执行 Compose 本地构建，下载 Node 基础镜像、依赖、规则内容和两种记忆模型。构建比运行更占资源，建议预留 8 GB 以上可用内存和 15 GB 以上磁盘空间。源码目录内若同时存在 `ogm-zh-image.tar`，脚本优先校验并导入该镜像。
