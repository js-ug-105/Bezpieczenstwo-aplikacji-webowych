/**
 * OAuth 2.0 + PKCE client
 * Implements Authorization Code Flow with PKCE (RFC 7636)
 */

const BACKEND_URL = 'http://localhost:3001';

class PKCEClient {
  constructor() {
    this.config = null;
    this.token = null;
    this.tokenExpiry = null;
  }

  // ── PKCE helpers ──────────────────────────────────────────────────────────

  /** Generate cryptographically random code verifier (43-128 chars) */
  generateCodeVerifier() {
    const array = new Uint8Array(64);
    crypto.getRandomValues(array);
    return this._base64urlEncode(array);
  }

  /** Derive S256 code challenge from verifier */
  async generateCodeChallenge(verifier) {
    const encoder = new TextEncoder();
    const data = encoder.encode(verifier);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return this._base64urlEncode(new Uint8Array(digest));
  }

  _base64urlEncode(array) {
    return btoa(String.fromCharCode(...array))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
  }

  // ── Config ────────────────────────────────────────────────────────────────

  async loadConfig() {
    if (this.config) return this.config;
    const res = await fetch(`${BACKEND_URL}/api/config`);
    this.config = await res.json();
    return this.config;
  }

  // ── Auth flow ─────────────────────────────────────────────────────────────

  async login() {
    const config = await this.loadConfig();

    // Generate PKCE pair
    const verifier = this.generateCodeVerifier();
    const challenge = await this.generateCodeChallenge(verifier);
    const state = this._base64urlEncode(crypto.getRandomValues(new Uint8Array(16)));

    // Persist for callback
    localStorage.setItem('pkce_verifier', verifier);
    localStorage.setItem('pkce_state', state);

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      redirect_uri: window.location.origin + '/callback.html',
      scope: 'openid profile email roles',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });

    window.location.href = `${config.authorizationEndpoint}?${params}`;
  }

  async handleCallback(code, state) {
    const config = await this.loadConfig();
    const savedState = localStorage.getItem('pkce_state');
    const verifier = localStorage.getItem('pkce_verifier');

    if (state !== savedState) throw new Error('State mismatch — possible CSRF attack');
    if (!verifier) throw new Error('No code verifier found');

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: config.clientId,
      code,
      redirect_uri: window.location.origin + '/callback.html',
      code_verifier: verifier,
    });

    const res = await fetch(config.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error_description || 'Token exchange failed');
    }

    const tokens = await res.json();
    this._storeTokens(tokens);

    localStorage.removeItem('pkce_verifier');
    localStorage.removeItem('pkce_state');

    return tokens;
  }

  async logout() {
    const config = await this.loadConfig();
    const idToken = localStorage.getItem('id_token');

    this._clearTokens();

    const params = new URLSearchParams({
      client_id: config.clientId,
      post_logout_redirect_uri: window.location.origin,
    });
    if (idToken) params.set('id_token_hint', idToken);

    window.location.href = `${config.endSessionEndpoint}?${params}`;
  }

  // ── Token management ──────────────────────────────────────────────────────

  _storeTokens(tokens) {
    localStorage.setItem('access_token', tokens.access_token);
    localStorage.setItem('refresh_token', tokens.refresh_token || '');
    localStorage.setItem('id_token', tokens.id_token || '');
    const expiry = Date.now() + (tokens.expires_in - 30) * 1000;
    localStorage.setItem('token_expiry', expiry.toString());
  }

  _clearTokens() {
    ['access_token', 'refresh_token', 'id_token', 'token_expiry'].forEach(k =>
      localStorage.removeItem(k)
    );
  }

  getAccessToken() {
    return localStorage.getItem('access_token');
  }

  isTokenExpired() {
    const expiry = localStorage.getItem('token_expiry');
    return !expiry || Date.now() > parseInt(expiry);
  }

  isLoggedIn() {
    return !!this.getAccessToken() && !this.isTokenExpired();
  }

  async refreshAccessToken() {
    const config = await this.loadConfig();
    const refreshToken = localStorage.getItem('refresh_token');
    if (!refreshToken) throw new Error('No refresh token');

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: config.clientId,
      refresh_token: refreshToken,
    });

    const res = await fetch(config.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!res.ok) {
      this._clearTokens();
      throw new Error('Refresh failed');
    }

    const tokens = await res.json();
    this._storeTokens(tokens);
    return tokens.access_token;
  }

  decodeToken(token) {
    try {
      const payload = token.split('.')[1];
      return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    } catch {
      return null;
    }
  }

  getCurrentUser() {
    const token = this.getAccessToken();
    if (!token) return null;
    const payload = this.decodeToken(token);
    if (!payload) return null;
    return {
      id: payload.sub,
      username: payload.preferred_username,
      email: payload.email,
      firstName: payload.given_name,
      lastName: payload.family_name,
      roles: (payload.realm_access?.roles || []).filter(
        r => !r.startsWith('default-roles') && r !== 'offline_access' && r !== 'uma_authorization'
      ),
    };
  }

  // ── Authenticated fetch ───────────────────────────────────────────────────

  async apiFetch(path, options = {}) {
    if (this.isTokenExpired()) {
      try {
        await this.refreshAccessToken();
      } catch {
        this._clearTokens();
        window.location.href = '/';
        return;
      }
    }

    const token = this.getAccessToken();
    const res = await fetch(`${BACKEND_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });

    if (res.status === 401) {
      this._clearTokens();
      window.location.href = '/';
      return;
    }

    return res;
  }
}

window.pkce = new PKCEClient();