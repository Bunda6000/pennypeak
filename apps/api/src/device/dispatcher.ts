import 'reflect-metadata';
import {
  HttpException,
  HttpStatus,
  type ExecutionContext,
  type PipeTransform,
  type Type,
} from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants.js';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum.js';
import { RequestMethod } from '@nestjs/common/enums/request-method.enum.js';
import type { INestApplicationContext } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { type ApiErrorBody, ErrorCode } from '@pennypeak/shared';
import { DEVICE_USER_ID } from './device-user.js';

export type DeviceMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface DeviceRequest {
  method: DeviceMethod;
  /** Path below `/api/v1`, with an optional query string, e.g. `/summary?month=2026-12`. */
  path: string;
  body?: unknown;
  /** An uploaded file (the Budget.xlsx import). */
  file?: { name: string; bytes: Uint8Array };
}

export interface DeviceResponse {
  status: number;
  body: unknown;
}

interface Route {
  method: DeviceMethod;
  segments: string[];
  controller: object;
  handlerName: string;
  handler: (...args: unknown[]) => unknown;
  args: ArgSpec[];
  status: number;
}

interface ArgSpec {
  index: number;
  type: number | 'custom';
  data: unknown;
  pipes: unknown[];
  factory?: (data: unknown, context: ExecutionContext) => unknown;
}

const METHODS: Record<number, DeviceMethod | undefined> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.DELETE]: 'DELETE',
};

function segmentsOf(...paths: string[]): string[] {
  return paths.flatMap((p) => p.split('/')).filter(Boolean);
}

/**
 * Answers `/api/v1` requests inside the browser by calling the same controller methods the server
 * calls (docs/adr/060-storage-modes.md). The routes, validation pipes and error bodies come from
 * the controllers' own decorators, so a device and the server cannot drift apart. Logging in is
 * skipped: the one person on the device is always the signed-in user.
 */
export class Dispatcher {
  private readonly routes: Route[];

  constructor(app: INestApplicationContext) {
    this.routes = collectRoutes(app);
  }

  async handle(request: DeviceRequest): Promise<DeviceResponse> {
    const [rawPath = '', rawQuery = ''] = request.path.split('?');
    const requested = segmentsOf(rawPath.replace(/^\/?api\/v1/, ''));
    const query = Object.fromEntries(new URLSearchParams(rawQuery));

    const match = this.find(request.method, requested);
    if (!match) return failure(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Not found.');

    try {
      const result = await this.invoke(match.route, match.params, query, request);
      if (result === undefined || result === null) {
        return { status: match.route.status === 200 ? 204 : match.route.status, body: null };
      }
      return { status: match.route.status, body: JSON.parse(JSON.stringify(result, jsonReplacer)) };
    } catch (error) {
      return errorResponse(error);
    }
  }

  private find(method: string, requested: string[]) {
    let best: { route: Route; params: Record<string, string>; literal: number } | null = null;
    for (const route of this.routes) {
      if (route.method !== method || route.segments.length !== requested.length) continue;
      const params: Record<string, string> = {};
      let literal = 0;
      const fits = route.segments.every((segment, i) => {
        const value = requested[i] as string;
        if (segment.startsWith(':')) {
          params[segment.slice(1)] = decodeURIComponent(value);
          return true;
        }
        if (segment === value) {
          literal += 1;
          return true;
        }
        return false;
      });
      // `categories/groups/order` must beat `categories/groups/:id`: more fixed words win.
      if (fits && (!best || literal > best.literal)) best = { route, params, literal };
    }
    return best;
  }

  private async invoke(
    route: Route,
    params: Record<string, string>,
    query: Record<string, string>,
    request: DeviceRequest,
  ): Promise<unknown> {
    const fakeRequest = { user: { id: DEVICE_USER_ID }, headers: {}, ip: 'device' };
    const context = {
      switchToHttp: () => ({ getRequest: () => fakeRequest, getResponse: () => ({}) }),
    } as unknown as ExecutionContext;

    const values: unknown[] = [];
    for (const arg of route.args) {
      let value: unknown;
      switch (arg.type) {
        case 'custom':
          value = arg.factory?.(arg.data, context);
          break;
        case RouteParamtypes.BODY:
          value = pick(request.body, arg.data);
          break;
        case RouteParamtypes.QUERY:
          value = arg.data ? query[arg.data as string] : query;
          break;
        case RouteParamtypes.PARAM:
          value = arg.data ? params[arg.data as string] : params;
          break;
        case RouteParamtypes.FILE:
          value = request.file
            ? { buffer: toBuffer(request.file.bytes), originalname: request.file.name }
            : undefined;
          break;
        case RouteParamtypes.HEADERS:
          value = arg.data ? undefined : {};
          break;
        default:
          value = undefined;
      }
      for (const pipe of arg.pipes) {
        const instance = (
          typeof pipe === 'function' ? new (pipe as Type<PipeTransform>)() : pipe
        ) as PipeTransform;
        value = await instance.transform(value, {
          type:
            arg.type === RouteParamtypes.BODY
              ? 'body'
              : arg.type === RouteParamtypes.QUERY
                ? 'query'
                : 'param',
          ...(typeof arg.data === 'string' ? { data: arg.data } : {}),
        });
      }
      values[arg.index] = value;
    }
    return route.handler.apply(route.controller, values);
  }
}

function pick(body: unknown, key: unknown): unknown {
  if (typeof key !== 'string') return body;
  return (body as Record<string, unknown> | undefined)?.[key];
}

function toBuffer(bytes: Uint8Array): unknown {
  const B = (globalThis as { Buffer?: { from(b: Uint8Array): unknown } }).Buffer;
  return B ? B.from(bytes) : bytes;
}

function collectRoutes(app: INestApplicationContext): Route[] {
  const routes: Route[] = [];
  const container = app.get(ModulesContainer);
  for (const module of container.values()) {
    for (const wrapper of module.controllers.values()) {
      const instance = wrapper.instance as object | undefined;
      const metatype = wrapper.metatype as Type | null;
      if (!instance || !metatype) continue;
      const basePath = Reflect.getMetadata(PATH_METADATA, metatype) as
        string | string[] | undefined;
      const base = Array.isArray(basePath) ? (basePath[0] ?? '') : (basePath ?? '');
      const proto = Object.getPrototypeOf(instance) as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const verb = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        const method = verb === undefined ? undefined : METHODS[verb];
        if (!method) continue;
        const path = (Reflect.getMetadata(PATH_METADATA, handler) as string | undefined) ?? '';
        const declared = Reflect.getMetadata(HTTP_CODE_METADATA, handler) as number | undefined;
        routes.push({
          method,
          segments: segmentsOf(base, path),
          controller: instance,
          handlerName: name,
          handler: handler as Route['handler'],
          args: argSpecs(metatype, name),
          status: declared ?? (method === 'POST' ? 201 : 200),
        });
      }
    }
  }
  return routes;
}

function argSpecs(controller: Type, handlerName: string): ArgSpec[] {
  const meta = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, handlerName) ?? {}) as Record<
    string,
    { index: number; data: unknown; pipes?: unknown[]; factory?: ArgSpec['factory'] }
  >;
  return Object.entries(meta).map(([key, value]) => {
    const type = key.includes('__customRouteArgs__') ? 'custom' : Number(key.split(':')[0]);
    return {
      index: value.index,
      type,
      data: value.data,
      pipes: value.pipes ?? [],
      ...(value.factory ? { factory: value.factory } : {}),
    };
  });
}

/** Amounts are BigInt in the database; JSON has no BigInt, so they travel as numbers like on the server. */
function jsonReplacer(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? Number(value) : value;
}

function failure(status: number, code: string, message: string): DeviceResponse {
  const body: ApiErrorBody = { error: { code, message } };
  return { status, body };
}

function errorResponse(error: unknown): DeviceResponse {
  if (error instanceof HttpException) {
    const payload = error.getResponse();
    const isBody =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof (payload as { error: unknown }).error === 'object';
    if (isBody) return { status: error.getStatus(), body: payload };
    const status = error.getStatus();
    return failure(status, status === 404 ? ErrorCode.NotFound : `HTTP_${status}`, error.message);
  }
  console.error(error);
  return failure(500, ErrorCode.Internal, 'Something went wrong. Please try again.');
}
