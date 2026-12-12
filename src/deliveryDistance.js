import { supabase } from './supabaseClient';

/* ═══════════════════════════════════════════════════════════
   REGION-BASED DELIVERY
   - A flat delivery fee per island group (Luzon / Visayas / Mindanao)
   - Config is stored in the `delivery_locations` table under a special row
   ═══════════════════════════════════════════════════════════ */

export const DELIVERY_CONFIG_ID = '__delivery_config__';

/* Regions a customer can choose at checkout. */
export const DELIVERY_REGIONS = [
    { id: 'luzon', label: 'Luzon', note: 'Metro Manila & nearby provinces' },
    { id: 'visayas', label: 'Visayas', note: 'Cebu, Iloilo, Bacolod, Leyte…' },
    { id: 'mindanao', label: 'Mindanao', note: 'Davao, Cagayan de Oro, GenSan…' },
];

export const DEFAULT_DELIVERY_CONFIG = {
    enabled: false,
    regions: { luzon: 0, visayas: 0, mindanao: 0 },
};

/* Keep a loaded config well-formed (regions always present). */
function normalize(cfg = {}) {
    return {
        enabled: !!cfg.enabled,
        regions: { ...DEFAULT_DELIVERY_CONFIG.regions, ...(cfg.regions || {}) },
    };
}

/* Delivery fee for the chosen region (0 when unset). */
export function regionFee(regionId, cfg) {
    const fee = Number(cfg?.regions?.[regionId]);
    return Number.isFinite(fee) && fee > 0 ? fee : 0;
}

/* ── Load / save the config row ── */
export async function loadDeliveryConfig() {
    try {
        const { data } = await supabase
            .from('delivery_locations')
            .select('*')
            .eq('id', DELIVERY_CONFIG_ID)
            .maybeSingle();
        if (data?.name) return normalize(JSON.parse(data.name));
    } catch { /* fall through to localStorage */ }

    try {
        const saved = localStorage.getItem('deliveryConfig');
        if (saved) return normalize(JSON.parse(saved));
    } catch { /* ignore */ }

    return normalize(DEFAULT_DELIVERY_CONFIG);
}

export async function saveDeliveryConfig(cfg) {
    const normalized = normalize(cfg);
    localStorage.setItem('deliveryConfig', JSON.stringify(normalized));
    const lowestFee = Math.min(...DELIVERY_REGIONS.map(r => Number(normalized.regions[r.id]) || 0));
    const { error } = await supabase
        .from('delivery_locations')
        .upsert([{ id: DELIVERY_CONFIG_ID, name: JSON.stringify(normalized), charge: Math.round(lowestFee) }], { onConflict: 'id' });
    if (error) throw error;
}
