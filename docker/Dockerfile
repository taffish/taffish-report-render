# This digest pins the multi-platform Python image, not Alpine's live APK index.
# If Bash disappears, check main/bash for BOTH architectures on this branch.
# Revalidate a replacement pin and its license in a new candidate, never float it.
FROM python:3.12-alpine@sha256:6d43704baacd1bfbe7c295d7f13079d5d8104ed33568873133f8fc69980419df AS runtime-seed

# stdlib-only renderer：去除安装器和开发头文件；final stage 不携带已删除的底层字节。
# TAFFISH 的 quoted container heredoc 使用 Bash；固定依赖，不在宿主安装。
RUN apk add --no-cache bash=5.3.9-r1 \
 && python3 -m pip uninstall --yes pip \
 && rm -rf /usr/local/include/python3.12 /usr/local/lib/python3.12/ensurepip

FROM scratch
COPY --from=runtime-seed / /
ENV PATH=/usr/local/bin:/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin
ENV LANG=C.UTF-8

COPY python /opt/taffish-report-render/python
COPY examples/editorial /opt/taffish-report-render/examples/editorial
COPY bin/report-render /usr/local/bin/report-render
COPY tests/*.py /opt/taffish-report-render/tests/
# The offline unittest suite shares this input with browser QA, not its driver.
COPY tests/browser/mono.toml /opt/taffish-report-render/tests/browser/mono.toml
COPY tools/prepare-chengdu-yuanda-report12-fixture.py /opt/taffish-report-render/tools/

ENV TAFFISH_ENV=TAFFISH
ENV TAFFISH_NAME=taffish-report-render
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONPATH=/opt/taffish-report-render/python

RUN chmod +x /usr/local/bin/report-render \
 && bash --version >/dev/null \
 && test -s /opt/taffish-report-render/python/taffish_report_render/assets/echarts-6.1.0.min.js \
 && test -s /opt/taffish-report-render/python/taffish_report_render/assets/plotly-1.2.0.min.js \
 && test -s /opt/taffish-report-render/python/taffish_report_render/assets/SOURCE.json \
 && test -s /opt/taffish-report-render/python/taffish_report_render/assets/LICENSE.plotly.txt \
 && test -s /opt/taffish-report-render/python/taffish_report_render/runtime_packs/ngl/ngl.js \
 && test -s /opt/taffish-report-render/python/taffish_report_render/runtime_packs/ngl/VERSION \
 && test -s /opt/taffish-report-render/python/taffish_report_render/runtime_packs/igv/igv.min.js \
 && test -s /opt/taffish-report-render/python/taffish_report_render/runtime_packs/igv/VERSION \
 && version=$(report-render --version 2>&1) && test "$version" = 'taffish-report-render 0.5.0-r1' \
 && python3 -c 'from pathlib import Path; from taffish_report_render.cli import mime_type_for_path; expected={".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".svg":"image/svg+xml"}; assert all(mime_type_for_path(Path("figure"+suffix)) == mime for suffix,mime in expected.items())' \
 && python3 -c 'from taffish_report_render import compiler, inspection, outputs, migration; from taffish_report_render.cli import load_asset_text; assert all(load_asset_text(f) for f in ("reader.js","reader.css","resources.js","presentation.js","presentation.css"))' \
 && echo 'b66b25aeb4df84e33199dc21694014d336d222cbd9deb0e5a7c14bd6aa0d0fd0  /opt/taffish-report-render/python/taffish_report_render/assets/echarts-6.1.0.min.js' | sha256sum -c - \
 && echo '60169d9df25530f1d5e29c663ceb18ea7492862acb308800fc5ab0f0bf31a41e  /opt/taffish-report-render/python/taffish_report_render/assets/plotly-1.2.0.min.js' | sha256sum -c - \
 && echo 'be8d4b16f1d73458efd70d2a3319ef2888fb6fa821732c319a99ff43a8e4f7e0  /opt/taffish-report-render/python/taffish_report_render/runtime_packs/ngl/ngl.js' | sha256sum -c - \
 && echo 'acf4ee99cdc91be884203930db9c395bc86267552933b483da0b609c16ea05aa  /opt/taffish-report-render/python/taffish_report_render/runtime_packs/igv/igv.min.js' | sha256sum -c -

WORKDIR /work
CMD ["python3"]
