from __future__ import annotations

from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.schema import CreateSchema

from app import models  # noqa: F401  (register all models)
from app.config import BASE_DIR, get_settings
from app.database import Base, make_database_engine

config = context.config
if config.config_file_name is not None:
    try:
        fileConfig(config.config_file_name, disable_existing_loggers=False)
    except Exception:
        pass

# Programmatic startup passes the exact engine URL; the CLI uses the configured database URL.
url = config.attributes.get("evident_url") or get_settings().database_url
schema = config.attributes.get("evident_schema", get_settings().postgres_schema) or None
if url.startswith("sqlite:///./"):
    url = f"sqlite:///{(BASE_DIR / url.replace('sqlite:///./', '')).as_posix()}"
config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True, dialect_opts={"paramstyle": "named"}, version_table_schema=schema)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = make_database_engine(url, schema or "", poolclass=pool.NullPool, hide_parameters=True)
    with connectable.connect() as connection:
        if schema:
            connection.execute(CreateSchema(schema, if_not_exists=True))
            connection.commit()
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True, version_table_schema=schema)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
