FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js login.js notify.js pause.js ./
RUN mkdir data && chown node:node data
USER node
CMD ["node", "server.js"]
