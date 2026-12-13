FROM prom/prometheus:v3.13.5@sha256:aafa9d694e6a883c02db516d9f6e5b84e14195f49a2a6456a4cca815edda72b9 AS release
ADD --checksum=sha256:19b5624e7a7af7459131b8187264e2bc9a00babc5400b556c73134307985e7af https://github.com/prometheus/prometheus/releases/download/v3.13.6/prometheus-3.13.6.linux-amd64.tar.gz /tmp/prometheus.tar.gz
USER root
RUN tar -xzf /tmp/prometheus.tar.gz -C /tmp

FROM prom/prometheus:v3.13.5@sha256:aafa9d694e6a883c02db516d9f6e5b84e14195f49a2a6456a4cca815edda72b9
COPY --from=release /tmp/prometheus-3.13.6.linux-amd64/prometheus /bin/prometheus
COPY --from=release /tmp/prometheus-3.13.6.linux-amd64/promtool /bin/promtool
