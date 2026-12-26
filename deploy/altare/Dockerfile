# Overlay the existing Chinese release without sending the project or any
# local game data to the builder. Altare keeps just one directory on update.
ARG GAME_IMAGE=ogm-zh:local
FROM ${GAME_IMAGE}

USER root
RUN set -eu; \
    mkdir /persist; chown node:node /persist; \
    for dir in data public/uploads public/generated public/generated-audio models/speech; do \
      rmdir "/app/$dir"; \
      ln -s "/persist/${dir##*/}" "/app/$dir"; \
    done

COPY start.sh /app/scripts/altare-start.sh
RUN sed -i 's/\r$//' /app/scripts/altare-start.sh
USER node
ENV ODM_SETUP_PRESET=zh-deepseek COOKIE_SECURE=1
ENTRYPOINT ["/bin/sh", "/app/scripts/altare-start.sh"]
CMD ["node", "server.js"]
