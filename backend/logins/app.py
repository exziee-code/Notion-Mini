from fastapi import Depends, FastAPI, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from .db import get_db, Base, engine
from .models import User
from .schemas import UserSchema, Login, userout
from .security import HashPassword, verify_password
from contextlib import asynccontextmanager
from .auth import get_token, verify_token
from pages.router import router as page_router, UPLOAD_DIR
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()

app = FastAPI(lifespan=lifespan)

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5500", "http://localhost:5500"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(page_router)

@app.post("/register/", response_model=userout)
async def register(data: UserSchema, 
                   db: AsyncSession = Depends(get_db)):
    user = User(username=data.username, 
                email= data.email, 
                hashed_password = HashPassword(data.password))
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user

@app.post("/user/login/")
async def login(data: Login, db: AsyncSession = Depends(get_db)):
    typed_password = data.password
    user = await db.scalar(select(User).where(User.email == data.email))
    if user is None or not verify_password(typed_password, user.hashed_password):
        raise HTTPException(status_code=401, detail="invalid credientals")
    else:
        return {"Token": get_token(user.id), "Token Type": "bearer"}

@app.get("/user/me", response_model=userout)
async def me(user: dict= Depends(verify_token)) -> User:
    return user