/**
 * AgriChain REST API Client
 */

const TOKEN_KEY = 'agrichain_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(endpoint, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(endpoint, {
      ...options,
      headers
    });
  } catch (err) {
    throw new Error(
      err?.message && !/failed to fetch/i.test(err.message)
        ? err.message
        : 'Unable to reach AgriChain server. Ensure the backend server is running.'
    );
  }

  const rawText = await response.text();
  let parsed = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      setToken(null);
    }
    const message = parsed?.error || parsed?.message || `HTTP error ${response.status}`;
    throw new Error(message);
  }

  if (rawText && parsed === null) {
    throw new Error('Unexpected non-JSON response from server');
  }

  return parsed ?? {};
}

export const api = {
  // Auth
  async login(email, password) {
    const data = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    setToken(data.token);
    return data;
  },

  async register(userData) {
    const data = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData)
    });
    setToken(data.token);
    return data;
  },

  async clerkLogin({ token, email, phone, name, avatar, role }) {
    const data = await request('/api/auth/clerk', {
      method: 'POST',
      body: JSON.stringify({ token, email, phone, name, avatar, role })
    });
    setToken(data.token);
    return data;
  },

  async getMe() {
    return request('/api/auth/me');
  },

  async logout() {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } catch (e) {
      // ignore
    } finally {
      setToken(null);
    }
  },

  // Batches
  async getBatches() {
    return request('/api/batches');
  },

  async getBatch(batchId) {
    return request(`/api/batches/${encodeURIComponent(batchId)}`);
  },

  async createBatch(batchData) {
    return request('/api/batches', {
      method: 'POST',
      body: JSON.stringify(batchData)
    });
  },

  async approveBatch(batchId, payload) {
    return request(`/api/batches/${encodeURIComponent(batchId)}/approve`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
  },

  async assignChamber(batchId, payload) {
    return request(`/api/batches/${encodeURIComponent(batchId)}/assign-chamber`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
  },

  async dispatchBatch(batchId, payload) {
    return request(`/api/batches/${encodeURIComponent(batchId)}/dispatch`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
  },

  async confirmBatchDelivery(batchId) {
    return request(`/api/batches/${encodeURIComponent(batchId)}/deliver`, {
      method: 'PATCH'
    });
  },

  async getMandiRates() {
    return request('/api/mandi-rates');
  },

  async logBatchQualityCheck(batchId, payload) {
    return request(`/api/batches/${encodeURIComponent(batchId)}/quality-check`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  // Notifications
  async getNotifications() {
    return request('/api/notifications');
  },

  async markNotificationRead(id) {
    return request(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
  },

  async markAllNotificationsRead() {
    return request('/api/notifications/read-all', {
      method: 'PATCH',
    });
  },

  // Chambers & Analytics
  async getChambers() {
    return request('/api/chambers');
  },

  async getAnalytics() {
    return request('/api/analytics');
  }
};

export default api;

