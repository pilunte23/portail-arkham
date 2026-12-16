FROM node:24-alpine AS validator
ENV CI=true
RUN apk add --no-cache git
WORKDIR /build
RUN git init arkham-build \
    && git -C arkham-build remote add origin https://github.com/arkham-build/arkham.build.git \
    && git -C arkham-build fetch --depth 1 origin 2d9475dfddf1d6da48695218fe42b2aa54dd651a \
    && git -C arkham-build switch --detach FETCH_HEAD
WORKDIR /build/arkham-build
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY arkham-validator.ts frontend/src/arkham-validator.ts
COPY arkham-validator.spec.ts frontend/src/arkham-validator.spec.ts
COPY arkham-validator.vite.ts frontend/arkham-validator.vite.ts
RUN npm run check --workspace frontend \
    && npm test --workspace frontend -- src/store/lib/deck-validation.spec.ts src/arkham-validator.spec.ts \
    && cd frontend && npm exec vite -- build --config arkham-validator.vite.ts
RUN mkdir -p /source/arkham-build /source/draft \
    && git archive HEAD | tar -x -C /source/arkham-build \
    && cp frontend/src/arkham-validator.ts frontend/src/arkham-validator.spec.ts frontend/arkham-validator.vite.ts /source/draft/
COPY Dockerfile compose.yaml nginx.conf index.html app.js engine.js style.css README.md tests.html .env.example /source/draft/
RUN tar -czf /build/arkham-build-source.tar.gz -C /source .

FROM nginx:1.27-alpine
RUN apk add --no-cache ca-certificates
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.js engine.js style.css /usr/share/nginx/html/
COPY --from=validator /build/arkham-build/frontend/validator-dist/arkham-validator.js /usr/share/nginx/html/
COPY --from=validator /build/arkham-build-source.tar.gz /usr/share/nginx/html/
