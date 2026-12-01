from fastapi import Depends, APIRouter, HTTPException
from logins.db import get_db
from logins.models import User
from logins.auth import verify_token
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from .Schemas import PageCreate, PageOut, PageUpdate
from .Models import Page
import uuid

router = APIRouter(prefix="/pages", tags=["pages"])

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
    page = await db.scalar(
        select(Page).where(Page.id == page_id, Page.owner_id == user.id)
    )
    if page is None:
        raise HTTPException(status_code=404, detail="Page not found")

    await db.delete(page)
    await db.commit()