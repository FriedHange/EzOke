import type { Server } from 'node:http';

export function createStaticServer(distDir: string): Server;
