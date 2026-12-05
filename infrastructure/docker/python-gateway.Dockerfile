# Python analytics module hosted by Graftcode Gateway (pattern from docs.graftcode.com quick-start).
FROM python:3.13-bookworm
WORKDIR /usr/app
COPY services/python-analytics/ /usr/app/python-analytics/
COPY infrastructure/gateway/cors.config /usr/app/cors.config
RUN curl -fsSL grft.dev/get/gg | sh && dpkg -i gg.deb && rm gg.deb
EXPOSE 80 81
# GC_PROJECT_KEY is read from the environment (never baked into the image).
CMD ["gg", "--modules", "./python-analytics/", "--runtime", "python", "--corsConfig", "./cors.config"]
