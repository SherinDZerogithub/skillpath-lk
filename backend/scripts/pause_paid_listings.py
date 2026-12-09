"""Close active paid listings for a free-only test launch. Run manually with python -m scripts.pause_paid_listings."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import update  # noqa: E402

from app.db import get_engine, init_db  # noqa: E402
from app.models import Listing, ListingStatus  # noqa: E402


def main():
    init_db()
    with get_engine().begin() as connection:
        result = connection.execute(
            update(Listing)
            .where(Listing.status == ListingStatus.active, Listing.price_lkr > 0)
            .values(status=ListingStatus.closed)
        )
    print(f"Closed {result.rowcount or 0} active paid listing(s).")


if __name__ == "__main__":
    main()
