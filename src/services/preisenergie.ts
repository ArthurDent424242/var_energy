import { format } from 'date-fns';

export interface PreisenergieTariff {
  id: string;
  name: string;
}

export interface PreisenergiePrice {
  valid_from: string;
  valid_to: string;
  net_value: number;
  gross_value: number;
  unit: string;
  components: Record<string, number>;
}

const TENANT_ID = 'EykeL1N6UaSLntzWV9tqRviPRct08ZpuZaTbzTXwYWheKLuz7h';

async function fetchStaticJson<T>(url: string, errorLabel: string): Promise<T[]> {
  const response = await fetch(url);
  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`${errorLabel}: ${response.statusText} ${errText}`);
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return [];
  }
  return response.json();
}

export async function fetchPreisenergiePrices(startDate: Date, endDate: Date): Promise<PreisenergiePrice[]> {
  if (import.meta.env.PROD) {
    const dateKey = format(startDate, 'yyyy-MM-dd');
    return fetchStaticJson<PreisenergiePrice>(
      `${import.meta.env.BASE_URL}data/preisenergie/${dateKey}.json`,
      'Failed to fetch preisenergie prices',
    );
  }

  const tariffId = '0e54e80c-7992-4da2-a957-5ef20b7cd480';
  const zipCode = '45889';
  const dsoCode = '9900221000006';
  const city = 'Gelsenkirchen';
  
  // Start is the start of requested date, End is start of next day
  const startStr = format(startDate, "yyyy-MM-dd'T'00:00:00'Z'");
  const endStr = format(endDate, "yyyy-MM-dd'T'00:00:00'Z'");

  const url = `/api/preisenergie/dynamic-tariffs/external-api/v1/tenants/${TENANT_ID}/tariffs/${tariffId}/prices?zip_code=${zipCode}&dso_code=${dsoCode}&city=${city}&valid_from=${startStr}&valid_to=${endStr}`;

  const response = await fetch(url);

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Failed to fetch preisenergie prices: ${response.statusText} ${errText}`);
  }

  return response.json();
}

export async function fetchAvailableTariffs(): Promise<PreisenergieTariff[]> {
  if (import.meta.env.PROD) {
    return fetchStaticJson<PreisenergieTariff>(
      `${import.meta.env.BASE_URL}data/preisenergie/tariffs.json`,
      'Failed to fetch tariffs',
    );
  }

  const url = `/api/preisenergie/dynamic-tariffs/external-api/v1/tenants/${TENANT_ID}/tariffs`;

  const response = await fetch(url);

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Failed to fetch tariffs: ${response.statusText} ${errText}`);
  }

  return response.json();
}
