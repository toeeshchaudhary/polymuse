# TypeScript transformations module hosted by Graftcode Gateway. TypeScript is built first (known limitation).
FROM node:24
WORKDIR /usr/app
COPY services/typescript-transforms/ /usr/app/typescript-transforms/
COPY infrastructure/gateway/cors.config /usr/app/cors.config
RUN cd typescript-transforms && npm install --no-save typescript && npx tsc -p tsconfig.json
RUN curl -fsSL grft.dev/get/gg | sh && dpkg -i gg.deb && rm gg.deb
EXPOSE 80 81
CMD ["gg", "./typescript-transforms/package.json", "--corsConfig", "./cors.config"]
