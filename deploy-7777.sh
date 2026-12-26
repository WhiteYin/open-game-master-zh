#!/bin/sh
# Run beside the installed compose.zh.yaml. Keep the existing project's volumes.
set -eu
cd "$(dirname "$0")"
die() { printf '%s\n' "$*" >&2; exit 1; }
domain=${1:-$(cat .ogm-domain 2>/dev/null || true)}
case "$domain" in *[!a-zA-Z0-9.-]*) die '请仅填写游戏域名。';; esac
printf '%s\n' "$domain" | grep -Eq '^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$' ||
  die '用法：sudo sh deploy-7777.sh 游戏域名'
grep -qx '  https:' compose.zh.yaml && grep -qx 'volumes:' compose.zh.yaml ||
  die '请把脚本放在中文版部署目录，与 compose.zh.yaml 放在一起。'
docker compose version >/dev/null
docker info >/dev/null
if command -v ss >/dev/null && [ -n "$(ss -H -ltn 'sport = :7777')" ]; then
  docker ps --filter label=com.docker.compose.project=ogm-zh --filter label=com.docker.compose.service=https \
    --format '{{.Ports}}' | grep -q ':7777->' || die '其他服务已占用 TCP 7777，请先检查。'
fi

# A manual DNS challenge works even when the CA cannot reach ports 80 and 443.
certdir=${OGM_CERT_DIR:-/etc/letsencrypt/live/$domain}
if [ -z "${OGM_CERT_DIR:-}" ] && { [ ! -s "$certdir/fullchain.pem" ] ||
    ! openssl x509 -in "$certdir/fullchain.pem" -noout -checkend 2592000 >/dev/null; }; then
  command -v certbot >/dev/null || die '请先安装 certbot。'
  echo "请按 Certbot 提示添加 TXT 记录 _acme-challenge.$domain，生效后再回车。"
  certbot certonly --manual --preferred-challenges dns --cert-name "$domain" -d "$domain"
fi
test -s "$certdir/fullchain.pem" && test -s "$certdir/privkey.pem" || die '缺少证书或私钥。'
openssl x509 -in "$certdir/fullchain.pem" -checkend 0 -noout >/dev/null || die '证书已过期。'
openssl x509 -in "$certdir/fullchain.pem" -noout -checkhost "$domain" | grep -q 'does match' ||
  die '证书域名不匹配。'
fingerprint=$(openssl x509 -in "$certdir/fullchain.pem" -noout -fingerprint -sha256)

cat > Caddyfile.7777 <<EOF
{
  auto_https off
}
https://$domain:7777 {
  tls /tls/fullchain.pem /tls/privkey.pem
  reverse_proxy game:3005
}
EOF
# Keep the original deployment files intact. Mount just this site's certificate
# and key. A changed certificate recreates the proxy to reopen Certbot symlinks.
{
  sed -e '/^  https:$/,$d' \
      -e "s|^      APP_PUBLIC_URL:.*|      APP_PUBLIC_URL: \"https://$domain:7777\"|" \
      -e 's/^      COOKIE_SECURE:.*/      COOKIE_SECURE: "1"/' compose.zh.yaml
  cat <<EOF
  https:
    image: caddy:2-alpine
    restart: unless-stopped
    depends_on:
      game:
        condition: service_healthy
    labels:
      ogm.certificate: "$fingerprint"
    ports:
      - "7777:7777/tcp"
    command: ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
    volumes:
      - ./Caddyfile.7777:/etc/caddy/Caddyfile:ro
      - "$certdir/fullchain.pem:/tls/fullchain.pem:ro"
      - "$certdir/privkey.pem:/tls/privkey.pem:ro"
      - certificates:/data
      - caddy-config:/config

EOF
  sed -n '/^volumes:$/,$p' compose.zh.yaml
} > compose.7777.yaml
compose() { docker compose -p ogm-zh -f compose.7777.yaml "$@"; }
compose config --quiet
compose run --rm --no-deps https caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
compose up -d --no-build
url="https://$domain:7777"
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl --noproxy '*' -fsS --max-time 4 --resolve "$domain:7777:127.0.0.1" "$url/api/health" >/dev/null; then
    echo "服务器本机 HTTPS 检查通过，请从外网访问 $url"
    openssl x509 -in "$certdir/fullchain.pem" -noout -enddate
    echo "手动 DNS 验证需在证书到期前 30 天内再次执行本脚本续期。"
    exit 0
  fi
  sleep 2
done
die '本机 HTTPS 检查未通过，请检查 docker logs ogm-zh-https-1 --tail 30。'
