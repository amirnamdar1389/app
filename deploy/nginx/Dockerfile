FROM nginx:1.27-alpine

RUN apk add --no-cache openssl

COPY zirra-ssl-entrypoint.sh /usr/local/bin/zirra-ssl-entrypoint.sh
RUN chmod +x /usr/local/bin/zirra-ssl-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/zirra-ssl-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
