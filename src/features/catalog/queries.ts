import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type {
  CatalogSettingsRow,
  ConstructionMethodRow,
  DesignPriceRow,
  DesignRow,
} from '@/types/database';

export function useDesigns() {
  return useQuery({
    queryKey: ['designs'],
    queryFn: async (): Promise<DesignRow[]> => {
      const { data, error } = await supabase
        .from('designs')
        .select('*')
        .order('sort')
        .order('name');
      if (error) throw error;
      return data;
    },
  });
}

export function useDesign(designId: string | undefined) {
  return useQuery({
    queryKey: ['design', designId],
    enabled: Boolean(designId),
    queryFn: async (): Promise<DesignRow | null> => {
      const { data, error } = await supabase
        .from('designs')
        .select('*')
        .eq('id', designId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useConstructionMethods() {
  return useQuery({
    queryKey: ['construction-methods'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ConstructionMethodRow[]> => {
      const { data, error } = await supabase
        .from('construction_methods')
        .select('*')
        .order('sort')
        .order('name');
      if (error) throw error;
      return data;
    },
  });
}

export function useDesignPrices() {
  return useQuery({
    queryKey: ['design-prices'],
    queryFn: async (): Promise<DesignPriceRow[]> => {
      const { data, error } = await supabase.from('design_prices').select('*');
      if (error) throw error;
      return data;
    },
  });
}

export function useCatalogSettings() {
  return useQuery({
    queryKey: ['catalog-settings'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<CatalogSettingsRow | null> => {
      const { data, error } = await supabase.from('catalog_settings').select('*').maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}
