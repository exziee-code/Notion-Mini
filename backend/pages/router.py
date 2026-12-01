from fastapi import Depends, APIRouter, HTTPException
from logins.db import get_db
from logins.models import User
from logins.auth import verify_token
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from .Schemas import PageCreate, PageOut, PageUpdate, ImageOut
from .Models import Page, Image
import uuid
from pathlib import Path
from fastapi import File, UploadFile
from fastapi.concurrency import run_in_threadpool

router = APIRouter(prefix="/pages", tags=["pages"])
UPLOAD_DIR = Path(__file__).resolve().parent.parent / "uploads"
MAX_IMAGE_BYTES = 5 * 1024 * 1024

def detect_extension(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return None

@router.post("/", response_model=PageOut, status_code=201)
async def create_page(
    data: PageCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(verify_token),
):
    page = Page(title=data.title, content= data.content, owner_id= user.id)
    db.add(page)
    await db.commit()
    await db.refresh(page)
    return page

@router.get("/", response_model=list[PageOut], status_code= 201)
async def get_pages(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(verify_token),
):  
    query = select(Page).where(Page.owner_id == user.id).order_by(Page.created_at.desc())
    pages = (await db.scalars(query)).all()
    return pages

@router.put("/{page_id}", response_model=PageOut)
async def update_page(
    page_id: uuid.UUID,
    data: PageUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(verify_token),
):
    page = await db.scalar(
        select(Page).where(Page.id == page_id, Page.owner_id == user.id)
    )
    if page is None:
        raise HTTPException(status_code=404, detail="Page not found")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(page, field, value)

    await db.commit()
    await db.refresh(page)
    return page

@router.delete("/{page_id}", status_code=204)
async def delete_page(
    page_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(verify_token),
):
    page = await get_own_page(page_id, db, user)
    result = await db.scalars(select(Image.filename).where(Image.page_id == page_id))
    filenames = result.all()
    await db.delete(page)
    await db.commit()
    for name in filenames:
        (UPLOAD_DIR / name).unlink(missing_ok=True)

async def get_own_page(page_id: uuid.UUID, db: AsyncSession, user: User) -> Page:
    page = await db.scalar(
        select(Page).where(Page.id == page_id, Page.owner_id == user.id)
    )
    if page is None:
        raise HTTPException(status_code=404, detail="Page not found")
    return page


@router.post("/{page_id}/images", response_model=ImageOut, status_code=201)
async def upload_image(
    page_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(verify_token),
):
    await get_own_page(page_id, db, user)

    data = await file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 5 MB")
    ext = detect_extension(data)
    if ext is None:
        raise HTTPException(status_code=400, detail="Only png, jpeg, webp and gif images are allowed")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{ext}"
    await run_in_threadpool((UPLOAD_DIR / filename).write_bytes, data)

    image = Image(page_id=page_id, filename=filename)
    db.add(image)
    await db.commit()
    await db.refresh(image)
    return image


@router.get("/{page_id}/images", response_model=list[ImageOut])
async def list_images(
    page_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(verify_token),
):
    await get_own_page(page_id, db, user)
    result = await db.scalars(
        select(Image).where(Image.page_id == page_id).order_by(Image.created_at)
    )
    return result.all()


@router.delete("/{page_id}/images/{image_id}", status_code=204)
async def delete_image(
    page_id: uuid.UUID,
    image_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(verify_token),
):
    await get_own_page(page_id, db, user)
    image = await db.scalar(
        select(Image).where(Image.id == image_id, Image.page_id == page_id)
    )
    if image is None:
        raise HTTPException(status_code=404, detail="Image not found")
    filename = image.filename
    await db.delete(image)
    await db.commit()
    (UPLOAD_DIR / filename).unlink(missing_ok=True)