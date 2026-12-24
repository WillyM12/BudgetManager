/** Client Enable Banking (https://enablebanking.com/docs/api/reference/). */
import type { Fetch } from './google.ts';
import { importPrivateKey, signJwt } from './jwt.ts';

const API = 'https://api.enablebanking.com';

export interface EbAccount {
  readonly uid: string;
  readonly name?: string | null;
  readonly account_id?: { iban?: string | null } | null;
}

export interface EbSession {
  readonly session_id: string;
  readonly accounts: readonly EbAccount[];
  readonly access?: { valid_until?: string };
}

export interface EbTransaction {
  readonly entry_reference?: string | null;
  readonly transaction_id?: string | null;
  readonly transaction_amount: { readonly amount: string; readonly currency: string };
  /** CRDT (crédit) ou DBIT (débit). */
  readonly credit_debit_indicator: string;
  readonly status: string;
  readonly booking_date?: string | null;
  readonly value_date?: string | null;
  readonly transaction_date?: string | null;
  readonly remittance_information?: readonly string[] | null;
  readonly creditor?: { name?: string | null } | null;
  readonly debtor?: { name?: string | null } | null;
}

export interface EbBalance {
  readonly balance_amount: { readonly amount: string; readonly currency: string };
  /** CLBD (comptable de clôture), ITBD (comptable intrajournalier), ITAV, XPCD… */
  readonly balance_type: string;
  readonly reference_date?: string | null;
}

/** Erreur de l'API : le statut permet de reconnaître une autorisation expirée. */
export class EbError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Enable Banking : erreur ${String(status)}`);
  }

  /** Autorisation expirée ou retirée : il faut reconnecter le compte. */
  get consentLost(): boolean {
    return (
      this.status === 401 ||
      this.status === 403 ||
      /EXPIRED_SESSION|REVOKED|CLOSED_SESSION|INVALID_SESSION/.test(this.body)
    );
  }
}

/**
 * En-têtes signalant que l'utilisateur est présent (« Actualiser ») : la banque
 * limite alors moins les consultations qu'en tâche planifiée.
 */
export interface PsuHeaders {
  readonly ip: string;
  readonly userAgent: string;
}

export class EnableBanking {
  private cached: { token: string; expiresAt: number } | null = null;

  constructor(
    private readonly appId: string,
    private readonly privateKeyPem: string,
    private readonly fetchFn: Fetch,
    private readonly now = () => Date.now(),
  ) {}

  private async token(): Promise<string> {
    if (this.cached && this.cached.expiresAt - 60_000 > this.now()) return this.cached.token;
    const iat = Math.floor(this.now() / 1000);
    const token = await signJwt(
      { typ: 'JWT', alg: 'RS256', kid: this.appId },
      { iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + 3600 },
      await importPrivateKey(this.privateKeyPem),
    );
    this.cached = { token, expiresAt: (iat + 3600) * 1000 };
    return token;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    psu?: PsuHeaders,
  ): Promise<T> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${await this.token()}`,
      'content-type': 'application/json',
    };
    if (psu) {
      headers['psu-ip-address'] = psu.ip;
      headers['psu-user-agent'] = psu.userAgent;
    }
    const response = await this.fetchFn(`${API}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new EbError(response.status, await response.text());
    return response.json<T>();
  }

  /** Durée maximale d'autorisation de la banque, en secondes (180 jours par défaut). */
  async maxConsentSeconds(name: string, country: string): Promise<number> {
    const { aspsps } = await this.request<{
      aspsps: { name: string; country: string; maximum_consent_validity?: number }[];
    }>('GET', `/aspsps?country=${encodeURIComponent(country)}`);
    const aspsp = aspsps.find((a) => a.name === name && a.country === country);
    if (!aspsp) throw new Error(`Banque introuvable chez Enable Banking : ${name} (${country})`);
    return aspsp.maximum_consent_validity ?? 180 * 86_400;
  }

  async startAuth(input: {
    aspspName: string;
    country: string;
    redirectUrl: string;
    state: string;
    validUntil: string;
  }): Promise<string> {
    const { url } = await this.request<{ url: string }>('POST', '/auth', {
      access: { valid_until: input.validUntil },
      aspsp: { name: input.aspspName, country: input.country },
      state: input.state,
      redirect_url: input.redirectUrl,
      psu_type: 'personal',
      language: 'fr',
    });
    return url;
  }

  createSession(code: string): Promise<EbSession> {
    return this.request<EbSession>('POST', '/sessions', { code });
  }

  /** Toutes les opérations depuis `dateFrom` (AAAA-MM-JJ), pages enchaînées. */
  async transactions(
    accountUid: string,
    dateFrom: string,
    psu?: PsuHeaders,
  ): Promise<EbTransaction[]> {
    const all: EbTransaction[] = [];
    let continuation = '';
    do {
      const query = new URLSearchParams({ date_from: dateFrom });
      if (continuation) query.set('continuation_key', continuation);
      const page = await this.request<{
        transactions?: EbTransaction[];
        continuation_key?: string | null;
      }>(
        'GET',
        `/accounts/${encodeURIComponent(accountUid)}/transactions?${query.toString()}`,
        undefined,
        psu,
      );
      all.push(...(page.transactions ?? []));
      continuation = page.continuation_key ?? '';
    } while (continuation);
    return all;
  }

  /** Soldes du compte, tels que la banque les donne. */
  async balances(accountUid: string, psu?: PsuHeaders): Promise<EbBalance[]> {
    const page = await this.request<{ balances?: EbBalance[] }>(
      'GET',
      `/accounts/${encodeURIComponent(accountUid)}/balances`,
      undefined,
      psu,
    );
    return page.balances ?? [];
  }
}
