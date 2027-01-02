# YuhShi's own virus check beside the rest: ClamAV unchanged from Debian (the one exception to G10; owner, 2026-12-24),
# with the settings and the door of infra/servers/scan-startup.sh, so there is one of each.
FROM debian:13-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends clamav-daemon clamav-freshclam python3 ca-certificates procps && rm -rf /var/lib/apt/lists/*
COPY infra/servers/scan-startup.sh /tmp/s
RUN sed -n "/^cat > \/etc\/clamav\/clamd.conf/,/^CONF$/p" /tmp/s | sed '1d;$d' > /etc/clamav/clamd.conf \
 && sed -n "/<<'GATEWAY'$/,/^GATEWAY$/p" /tmp/s | sed "1d;\$d;s/('127.0.0.1', int/('0.0.0.0', int/" > /scan.py \
 && grep -q '^StreamMaxLength' /etc/clamav/clamd.conf && grep -q "'0.0.0.0'" /scan.py && python3 -m py_compile /scan.py && rm /tmp/s
CMD ["sh", "-c", "mkdir -p /run/clamav && chown clamav:clamav /run/clamav /var/lib/clamav; ls /var/lib/clamav/daily.c?d >/dev/null 2>&1 || freshclam --quiet || true; freshclam -d & until ls /var/lib/clamav/main.c?d >/dev/null 2>&1; do sleep 10; done; clamd & exec python3 /scan.py"]
