import type postgres from "postgres";

export function temChavesPush(): boolean;
export function enviarAvisos(sql: postgres.Sql, log?: (msg: string) => void): Promise<number>;
export function gerarChaves(): { publicKey: string; privateKey: string };
