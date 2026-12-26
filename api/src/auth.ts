import {
  BadRequestException, Body, Controller, Get, HttpException, Injectable, Logger,
  OnModuleDestroy, Post, Put, Req, Res, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import { Pool } from 'pg';

const DAYS = 30;
const COOKIE = 'session';
// Only these browser settings are saved.
const KEY = /^(drawings|ict4|favorites|style:[a-z0-9-]{1,40})$/i;

const sha = (text: string) => createHash('sha256').update(text).digest();
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

/** APP_USERS="name:password,name2:password2". Without it there is no login. */
function users(): Map<string, string> {
  const list = new Map<string, string>();
  for (const part of (process.env.APP_USERS ?? '').split(',')) {
    const i = part.indexOf(':');
    const name = part.slice(0, i).trim();
    const password = part.slice(i + 1).trim();
    if (i > 0 && name && password) list.set(name, password);
  }
  return list;
}

/** Changing a password also signs that user out everywhere. */
function sign(name: string, password: string, expires: number) {
  const secret = `${process.env.USER_DATABASE_URL}|${password}`;
  return createHmac('sha256', secret).update(`${name}|${expires}`).digest('base64url');
}

function signedIn(req: Request): string | null {
  const cookie = req.headers.cookie?.split('; ').find((c) => c.startsWith(`${COOKIE}=`));
  const [name64, expires, mac] = cookie?.slice(COOKIE.length + 1).split('.') ?? [];
  if (!name64 || !expires || !mac) return null;
  const name = Buffer.from(name64, 'base64url').toString();
  const password = users().get(name);
  if (!password || Number(expires) < Date.now()) return null;
  return same(mac, sign(name, password, Number(expires))) ? name : null;
}

@Injectable()
export class UserStore implements OnModuleDestroy {
  private readonly log = new Logger(UserStore.name);
  private pool?: Pool;
  private ready?: Promise<unknown>;

  async query(text: string, values: unknown[] = []) {
    const url = process.env.USER_DATABASE_URL;
    if (!url) throw new ServiceUnavailableException('USER_DATABASE_URL is not set');
    if (!this.pool) {
      this.pool = new Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 15_000 });
      // Neon closes idle connections. That must not stop the server.
      this.pool.on('error', (e) => this.log.warn(e.message));
    }
    try {
      this.ready ??= this.pool.query(
        `CREATE TABLE IF NOT EXISTS user_state (
           username text NOT NULL, key text NOT NULL, value text NOT NULL,
           updated timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (username, key))`,
      );
      await this.ready;
      return await this.pool.query(text, values);
    } catch (e) {
      this.ready = undefined;
      this.log.warn((e as Error).message);
      throw new ServiceUnavailableException('The user database cannot be reached');
    }
  }

  async onModuleDestroy() {
    await this.pool?.end();
  }
}

@Controller('api')
export class AuthController {
  private fails = new Map<string, { count: number; until: number }>();

  constructor(private readonly store: UserStore) {}

  private user(req: Request): string {
    const name = signedIn(req);
    if (!name) throw new UnauthorizedException('Please log in');
    return name;
  }

  @Get('me')
  me(@Req() req: Request) {
    return { required: users().size > 0, user: signedIn(req) };
  }

  @Post('login')
  login(@Body() body: { username?: string; password?: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const name = String(body?.username ?? '').trim();
    const password = users().get(name);
    let fail = this.fails.get(name);
    if (fail && fail.until < Date.now()) fail = undefined;
    if (fail && fail.count >= 10) throw new HttpException('Too many tries. Wait 15 minutes.', 429);
    if (!password || !same(String(body?.password ?? ''), password)) {
      // Count only real names, so made-up names cannot fill the memory.
      if (password) this.fails.set(name, { count: (fail?.count ?? 0) + 1, until: Date.now() + 15 * 60_000 });
      throw new UnauthorizedException('Wrong username or password');
    }
    this.fails.delete(name);
    const expires = Date.now() + DAYS * 86_400_000;
    const token = `${Buffer.from(name).toString('base64url')}.${expires}.${sign(name, password, expires)}`;
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: DAYS * 86_400_000 });
    return { user: name };
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(COOKIE);
    return {};
  }

  @Get('state')
  async load(@Req() req: Request) {
    const { rows } = await this.store.query('SELECT key, value FROM user_state WHERE username = $1', [this.user(req)]);
    return Object.fromEntries(rows.map((r: { key: string; value: string }) => [r.key, r.value]));
  }

  @Put('state')
  async save(@Req() req: Request, @Body() body: Record<string, unknown>) {
    const name = this.user(req);
    const entries = Object.entries(body ?? {});
    if (entries.length > 100 || entries.some(([k, v]) => !KEY.test(k) || typeof v !== 'string')) {
      throw new BadRequestException('Unknown setting');
    }
    for (const [key, value] of entries) {
      await this.store.query(
        `INSERT INTO user_state (username, key, value) VALUES ($1, $2, $3)
         ON CONFLICT (username, key) DO UPDATE SET value = $3, updated = now()`,
        [name, key, value],
      );
    }
    return {};
  }
}
