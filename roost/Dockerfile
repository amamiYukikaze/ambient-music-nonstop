FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 AMN_DATA=/store/state AMN_MEDIA=/store/media
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt && pip check \
    && groupadd -g 10001 amn && useradd -M -u 10001 -g amn amn \
    && install -d -m 0700 -o amn -g amn /store
COPY . .
RUN chmod -R a+rX /app
USER 10001:10001
RUN python -B -c "from amn_server.source import archive; archive()"
ENTRYPOINT ["python","-m","amn_server"]
CMD ["serve"]
