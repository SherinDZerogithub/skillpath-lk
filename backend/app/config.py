"""Application settings, read from environment variables or backend/.env."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "SkillPath LK"
    environment: str = "development"  # development | test | production

    # PostgreSQL + PostGIS: users, profiles, evidence, marketplace
    database_url: str = "postgresql+psycopg://skillpath:skillpath@localhost:5432/skillpath"

    # Neo4j: skill / occupation knowledge graph
    graph_backend: str = "neo4j"  # neo4j | memory (memory = load CSVs, used in tests/offline demo)
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "skillpath-dev"

    # Auth: university e-mail OTP + JWT
    jwt_secret: str = "change-me-in-.env"
    jwt_minutes: int = 60 * 8
    otp_minutes: int = 10
    otp_max_attempts: int = 5
    otp_max_requests: int = 5  # codes one address may request per 15 minutes
    allowed_email_domains: list[str] = ["sjp.ac.lk"]  # covers *.sjp.ac.lk (e.g. students' subdomains)
    smtp_host: str | None = None  # if unset, OTPs are printed to the server log (development only)
    smtp_port: int = 587
    smtp_starttls: bool = True  # False for the local Mailpit catcher in docker-compose
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "no-reply@skillpath.local"

    # Data
    reference_dir: Path = REPO_ROOT / "data" / "reference"
    curated_dir: Path = REPO_ROOT / "data" / "curated"

    # Extraction
    distilbert_model_dir: Path = REPO_ROOT / "ml" / "models" / "distilbert-skill-ner"
    github_token: str | None = None  # raises GitHub REST limit from 60 to 5,000 requests/hour
    # Offline demo profiles: GitHub usernames starting with "demo-" are read from <dir>/<username>.json
    github_demo_dir: Path = REPO_ROOT / "data" / "demo" / "github"
    allow_demo_github: bool = False

    # Feature flags for supervisor-dependent scope
    enable_cssi: bool = False  # Country-Based Salary Sequence Integration (needs supervisor approval)
    show_demo_salaries: bool = True
    allow_paid_sessions: bool = False
    research_info_url: str | None = None
    research_consent_version: str = "v1"
    # Store consenting students' imported documents for the extraction study. Keep false until ethics approval.
    research_collection: bool = False

    cors_origins: list[str] = ["http://localhost:5173"]

    def check_production(self) -> None:
        """Refuse to start a production server with development secrets."""
        if self.environment != "production":
            return
        if self.jwt_secret in DEV_JWT_SECRETS or len(self.jwt_secret) < 32:
            raise RuntimeError("Set JWT_SECRET to a random value of at least 32 characters before running in production "
                               "(python -c \"import secrets; print(secrets.token_urlsafe(48))\").")
        if not self.smtp_host:
            raise RuntimeError("Set SMTP_HOST before running in production: sign-in codes are sent by e-mail.")


DEV_JWT_SECRETS = {"change-me-in-.env", "change-me"}


@lru_cache
def get_settings() -> Settings:
    return Settings()
