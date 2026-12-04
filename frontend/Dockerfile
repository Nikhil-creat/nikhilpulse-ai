FROM node:22-alpine AS build
WORKDIR /w
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine
WORKDIR /srv
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node /w/.next/standalone ./
COPY --from=build --chown=node /w/.next/static ./.next/static
COPY --from=build --chown=node /w/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
