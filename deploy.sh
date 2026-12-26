#!/bin/sh
# The same launcher accepts the source tree or the packaged Linux image.
set -eu
cd "$(dirname "$0")"
die() { printf '%s\n' "$*" >&2; exit 1; }
command -v docker >/dev/null || die '需要安装 Docker Engine 和 Docker Compose v2。'
docker compose version >/dev/null 2>&1 || die '找不到 docker compose，请安装 Compose v2。'
docker info >/dev/null 2>&1 || die '无法连接 Docker，请确认服务已启动且当前用户有权限。'

[ "$#" -le 1 ] || die '用法：sh deploy.sh [游戏域名]'
OGM_DOMAIN=${1:-${OGM_DOMAIN:-}}
if [ -z "$OGM_DOMAIN" ] && [ -f .ogm-domain ]; then
  OGM_DOMAIN=$(cat .ogm-domain)
fi
export OGM_DOMAIN
export OGM_PORT=${OGM_PORT:-3005}
case "$OGM_PORT" in *[!0-9]*|0*) die 'OGM_PORT 必须是 1 到 65535 的整数。';; esac
[ "$OGM_PORT" -le 65535 ] || die 'OGM_PORT 超出范围。'
export COMPOSE_PROFILES="" OGM_SECURE="" OGM_PUBLIC_URL=""
if [ -n "$OGM_DOMAIN" ]; then
  case "$OGM_DOMAIN" in *[!a-zA-Z0-9.-]*) die '只填写域名，不含协议、端口或路径。';; esac
  printf '%s\n' "$OGM_DOMAIN" | grep -Eq '^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$' || die '请填写已解析到本机的完整域名。'
  export COMPOSE_PROFILES=https OGM_SECURE=1 OGM_PUBLIC_URL="https://$OGM_DOMAIN"
fi
compose() { docker compose -p ogm-zh -f compose.zh.yaml "$@"; }
compose config --quiet
if [ -f ogm-zh-image.tar ]; then
  command -v sha256sum >/dev/null || die '请安装 coreutils 以校验镜像。'
  sha256sum -c ogm-zh-image.tar.sha256 || die '镜像损坏，请重新上传完整部署包。'
  docker load -i ogm-zh-image.tar
elif [ -f Dockerfile ] && [ -d src ]; then
  compose build game
else
  die '未找到镜像或源码，请解压完整部署包。'
fi
compose up -d --no-build
cid=$(compose ps -q game)
[ -n "$cid" ] || die '游戏容器没有启动，请查看 docker compose -f compose.zh.yaml logs game。'
tries=0
while [ "$(docker inspect -f '{{.State.Health.Status}}' "$cid")" != healthy ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 75 ] || die '健康检查超时，请查看 docker compose -f compose.zh.yaml logs game。'
  sleep 2
done
if [ -n "$OGM_DOMAIN" ]; then
  printf '%s\n' "$OGM_DOMAIN" > .ogm-domain
  echo "游戏已启动：$OGM_PUBLIC_URL （首次签发 HTTPS 证书可能需要稍候）"
else
  echo "游戏已启动：http://127.0.0.1:$OGM_PORT"
  echo "远程服务器可在自己的电脑上运行 ssh -N -L $OGM_PORT:127.0.0.1:$OGM_PORT 用户名@服务器IP"
fi
echo '首次注册需要设置代码。仅在自己的终端运行下列命令查看，请勿分享日志。'
echo 'docker compose -f compose.zh.yaml logs game | grep "?setup=" | tail -1'
echo '首次设置已预选简体中文和 DeepSeek。请在网页填入自己的 API 密钥并选择模型。'
