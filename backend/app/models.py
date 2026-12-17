"""PostgreSQL/PostGIS schema.

The knowledge graph (skills, occupations, prerequisite edges) lives in Neo4j. PostgreSQL holds
people, their evidence, governance records and the marketplace. Skills are referenced by their
ESCO URI so both stores share one identifier.
"""
import enum
from datetime import date, datetime

from geoalchemy2 import Geography
from sqlalchemy import (
    JSON, Boolean, Date, DateTime, Enum, Float, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class Role(str, enum.Enum):
    student = "student"
    cgu = "cgu"            # Career Guidance Unit: career content review + marketplace moderation
    it_admin = "it_admin"  # IT Administration: accounts, infrastructure, technical settings
    researcher = "researcher"  # project researcher / supervisor: pseudonymous research samples and annotation


class ReviewStatus(str, enum.Enum):
    pending = "pending"
    approved = "approved"
    rejected = "rejected"


class MilestoneStatus(str, enum.Enum):  # 3-state milestone tracking
    not_started = "not_started"
    in_progress = "in_progress"
    completed = "completed"


class SkillSource(str, enum.Enum):
    manual = "manual"
    github = "github"
    linkedin = "linkedin"
    certificate = "certificate"


class Department(Base):
    __tablename__ = "departments"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    faculty: Mapped[str] = mapped_column(String(200))


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, index=True)  # synthetic demo record; wiped by seed_demo --wipe
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    full_name: Mapped[str | None] = mapped_column(String(200))
    role: Mapped[Role] = mapped_column(Enum(Role), default=Role.student)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    profile: Mapped["StudentProfile"] = relationship(back_populates="user", uselist=False)


class OtpCode(Base):
    __tablename__ = "otp_codes"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), index=True)
    code_hash: Mapped[str] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    used: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class StudentProfile(Base):
    __tablename__ = "student_profiles"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True)
    github_username: Mapped[str | None] = mapped_column(String(100))
    target_occupation_uri: Mapped[str | None] = mapped_column(String(300))
    riasec_code: Mapped[str | None] = mapped_column(String(6))  # e.g. "IRC" from onboarding
    postal_code: Mapped[str | None] = mapped_column(String(10))  # GeoNames LK postal code (approximate area only)
    research_consent: Mapped[bool] = mapped_column(Boolean, default=False)
    research_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    research_consent_version: Mapped[str | None] = mapped_column(String(20))
    avatar_colour: Mapped[str | None] = mapped_column(String(10))

    user: Mapped[User] = relationship(back_populates="profile")
    skills: Mapped[list["StudentSkill"]] = relationship(back_populates="profile", cascade="all, delete-orphan")
    milestones: Mapped[list["Milestone"]] = relationship(back_populates="profile", cascade="all, delete-orphan")


class StudentSkill(Base):
    """A skill only counts toward gap analysis once the student has confirmed it."""
    __tablename__ = "student_skills"
    __table_args__ = (UniqueConstraint("profile_id", "skill_uri", "source"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id"))
    skill_uri: Mapped[str] = mapped_column(String(300), index=True)
    source: Mapped[SkillSource] = mapped_column(Enum(SkillSource))
    evidence_text: Mapped[str | None] = mapped_column(Text)  # the matched phrase, never the full document
    confidence: Mapped[float | None] = mapped_column(Float)
    confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    profile: Mapped[StudentProfile] = relationship(back_populates="skills")


class Milestone(Base):
    __tablename__ = "milestones"
    __table_args__ = (UniqueConstraint("profile_id", "occupation_uri", "skill_uri"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id"))
    occupation_uri: Mapped[str] = mapped_column(String(300))
    skill_uri: Mapped[str] = mapped_column(String(300))
    status: Mapped[MilestoneStatus] = mapped_column(Enum(MilestoneStatus), default=MilestoneStatus.not_started)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    profile: Mapped[StudentProfile] = relationship(back_populates="milestones")


# ---------- Objective 3: local career intelligence (CGU-governed) ----------

class SalaryObservation(Base):
    __tablename__ = "salary_observations"
    id: Mapped[int] = mapped_column(primary_key=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, index=True)  # synthetic demo record; wiped by seed_demo --wipe
    occupation_uri: Mapped[str] = mapped_column(String(300), index=True)
    job_title: Mapped[str] = mapped_column(String(200))
    experience_level: Mapped[str] = mapped_column(String(20))  # entry | mid | senior
    min_lkr: Mapped[float | None] = mapped_column(Numeric(12, 2))
    max_lkr: Mapped[float | None] = mapped_column(Numeric(12, 2))
    period: Mapped[str] = mapped_column(String(10), default="month")
    gross_or_net: Mapped[str] = mapped_column(String(10), default="gross")
    observation_date: Mapped[date] = mapped_column(Date)
    location: Mapped[str | None] = mapped_column(String(100))
    source_name: Mapped[str] = mapped_column(String(200))
    source_url: Mapped[str] = mapped_column(String(500))
    method: Mapped[str] = mapped_column(String(50))  # job_ad | official_statistic | survey | other
    review_status: Mapped[ReviewStatus] = mapped_column(Enum(ReviewStatus), default=ReviewStatus.pending)
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    submitted_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class LearningResource(Base):
    __tablename__ = "learning_resources"
    id: Mapped[int] = mapped_column(primary_key=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, index=True)  # synthetic demo record; wiped by seed_demo --wipe
    title: Mapped[str] = mapped_column(String(300))
    provider: Mapped[str] = mapped_column(String(200))
    url: Mapped[str] = mapped_column(String(500))
    skill_uri: Mapped[str] = mapped_column(String(300), index=True)
    is_local: Mapped[bool] = mapped_column(Boolean, default=False)
    cost_lkr: Mapped[float | None] = mapped_column(Numeric(12, 2))
    page_checked: Mapped[date | None] = mapped_column(Date)
    review_status: Mapped[ReviewStatus] = mapped_column(Enum(ReviewStatus), default=ReviewStatus.pending)
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    suggested_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    submitted_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(Text)


class PrerequisiteReview(Base):
    """Governance record for a learn-before edge. Approved rows are pushed into Neo4j as :PREREQUISITE_OF."""
    __tablename__ = "prerequisite_reviews"
    __table_args__ = (UniqueConstraint("prerequisite_skill_uri", "dependent_skill_uri", "scope"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, index=True)  # synthetic demo record; wiped by seed_demo --wipe
    prerequisite_skill_uri: Mapped[str] = mapped_column(String(300))
    dependent_skill_uri: Mapped[str] = mapped_column(String(300))
    scope: Mapped[str] = mapped_column(String(300), default="global")  # "global" or an occupation URI
    evidence_url: Mapped[str | None] = mapped_column(String(500))
    evidence_location: Mapped[str | None] = mapped_column(String(200))
    rationale: Mapped[str | None] = mapped_column(Text)
    review_status: Mapped[ReviewStatus] = mapped_column(Enum(ReviewStatus), default=ReviewStatus.pending)
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    proposed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    submitted_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


# ---------- Objective 4: verified peer skill marketplace ----------

class ListingStatus(str, enum.Enum):
    active = "active"
    hidden = "hidden"   # hidden by CGU moderation
    closed = "closed"


class Listing(Base):
    __tablename__ = "listings"
    id: Mapped[int] = mapped_column(primary_key=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, index=True)  # synthetic demo record; wiped by seed_demo --wipe
    tutor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    skill_uri: Mapped[str] = mapped_column(String(300), index=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text)
    price_lkr: Mapped[float] = mapped_column(Numeric(10, 2), default=0)
    mode: Mapped[str] = mapped_column(String(20), default="online")  # online | in_person | both
    # Approximate area only: centroid of the tutor's GeoNames postal code, never a live location.
    area: Mapped[object | None] = mapped_column(Geography(geometry_type="POINT", srid=4326))
    area_label: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[ListingStatus] = mapped_column(Enum(ListingStatus), default=ListingStatus.active)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RequestStatus(str, enum.Enum):
    requested = "requested"
    accepted = "accepted"
    declined = "declined"
    completed = "completed"
    cancelled = "cancelled"


class SessionRequest(Base):
    __tablename__ = "session_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("listings.id"), index=True)
    learner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    note: Mapped[str | None] = mapped_column(Text)
    proposed_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[RequestStatus] = mapped_column(Enum(RequestStatus), default=RequestStatus.requested)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Message(Base):
    """In-system messaging, threaded by session request (only the learner and tutor can post)."""
    __tablename__ = "messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[int] = mapped_column(ForeignKey("session_requests.id"), index=True)
    sender_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str] = mapped_column(Text)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Notification(Base):
    """In-app peer activity notice, retained until the recipient reads it."""
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    recipient_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    request_id: Mapped[int | None] = mapped_column(ForeignKey("session_requests.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[int] = mapped_column(primary_key=True)
    reporter_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    listing_id: Mapped[int | None] = mapped_column(ForeignKey("listings.id"))
    message_id: Mapped[int | None] = mapped_column(ForeignKey("messages.id"))
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="open")  # open | actioned | dismissed
    handled_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PostalLocation(Base):
    """GeoNames Sri Lanka postal codes (CC BY 4.0), loaded by scripts/load_reference_data.py."""
    __tablename__ = "postal_locations"
    id: Mapped[int] = mapped_column(primary_key=True)
    postal_code: Mapped[str] = mapped_column(String(10), index=True)
    place_name: Mapped[str] = mapped_column(String(200))
    district: Mapped[str | None] = mapped_column(String(100))
    province: Mapped[str | None] = mapped_column(String(100))
    point: Mapped[object] = mapped_column(Geography(geometry_type="POINT", srid=4326))


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(100))
    target: Mapped[str | None] = mapped_column(String(300))
    detail: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------- Objective 1 research data: consented, pseudonymous extraction samples ----------

class ResearchParticipant(Base):
    """Links a consenting student to a pseudonym (P001...). Only this table knows who a participant is;
    researchers see the code only. Deleted (with every sample) when consent is withdrawn or the account goes."""
    __tablename__ = "research_participants"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ResearchSample(Base):
    """One document a consenting student imported (GitHub README, LinkedIn text, certificate), with the
    model's predictions at the time and, once annotated, the human gold-standard skill spans."""
    __tablename__ = "research_samples"
    __table_args__ = (UniqueConstraint("participant_id", "source_type", "text_hash"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    participant_id: Mapped[int] = mapped_column(ForeignKey("research_participants.id", ondelete="CASCADE"), index=True)
    source_type: Mapped[str] = mapped_column(String(20))       # github | linkedin | certificate
    ref: Mapped[str] = mapped_column(String(200))              # repository name, "LinkedIn profile", "certificate"
    text: Mapped[str] = mapped_column(Text)                    # the student's own name / e-mail / GitHub name redacted
    text_hash: Mapped[str] = mapped_column(String(64))
    signals: Mapped[list] = mapped_column(JSON, default=list)  # GitHub languages/topics, LinkedIn skills list
    predictions: Mapped[list] = mapped_column(JSON, default=list)   # [{start, end, text, uris, confidence, method}]
    method: Mapped[str] = mapped_column(String(30))            # dictionary | distilbert
    consent_reference: Mapped[str] = mapped_column(String(60))
    annotation: Mapped[list | None] = mapped_column(JSON)      # [{start, end, text, uri | null}] gold spans
    status: Mapped[str] = mapped_column(String(20), default="new", index=True)  # new | annotated | reviewed | excluded
    note: Mapped[str | None] = mapped_column(Text)
    annotator_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    annotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
