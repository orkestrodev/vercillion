FROM node:22-alpine
WORKDIR /app

COPY package.json tsconfig.json ./
RUN npm install

COPY src ./src
RUN npm run build

EXPOSE 4100
CMD ["node", "dist/workflows/erp-write.js"]
