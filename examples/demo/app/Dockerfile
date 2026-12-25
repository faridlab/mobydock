# The whole application is two shell scripts: the PostgreSQL image already has a shell, a
# PostgreSQL client and `nc`, so building it downloads nothing else.
FROM postgres:16.14-alpine@sha256:57c72fd2a128e416c7fcc499958864df5301e940bca0a56f58fddf30ffc07777
ARG APP_VERSION
COPY versions/ /demo/versions/
# A version holds its own migrations and those of every version before it.
RUN set -eu; \
    test -d "/demo/versions/$APP_VERSION"; \
    mkdir /demo/migrations; \
    for folder in /demo/versions/*/; do \
      cp "$folder"*.sql /demo/migrations/; \
      if [ "$(basename "$folder")" = "$APP_VERSION" ]; then break; fi; \
    done
COPY --chmod=755 serve.sh migrate.sh /demo/
ENV APP_VERSION=$APP_VERSION
ENTRYPOINT []
CMD ["nc", "-lk", "-p", "8080", "-e", "/demo/serve.sh"]
