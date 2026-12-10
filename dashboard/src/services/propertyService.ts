import { Property, PropertyFormData } from '../types/property';
import { sheetsApi } from './sheetsApi';
import { apiFetch } from './api';

export const propertyService = {
  // Get all properties from backend.
  async getAllProperties({ fresh = false }: { fresh?: boolean } = {}): Promise<Property[]> {
    return sheetsApi.getProperties({ fresh });
  },

  // Get property by ID
  async getProperty(id: string, { fresh = false }: { fresh?: boolean } = {}): Promise<Property | null> {
    const properties = await this.getAllProperties({ fresh });
    return properties.find(p => p.id === id) || null;
  },

  // Create new property
  async createProperty(data: PropertyFormData): Promise<{ ok: boolean; id?: string; message: string }> {
    try {
      const response = await apiFetch('/properties', {
        method: 'POST',
        body: JSON.stringify({
          property_name: data.name,
          city: data.city
        })
      });

      const result = await response.json();
      
      if (result.ok && result.data) {
        return { 
          ok: true, 
          id: result.data.property_id,
          message: `Property "${data.name}" created successfully`
        };
      } else {
        return { 
          ok: false, 
          message: result.error || 'Failed to create property'
        };
      }
    } catch (err) {
      console.error('Error creating property:', err);
      return { ok: false, message: 'Error creating property' };
    }
  },

  // Update property metadata
  async updateProperty(id: string, data: Partial<PropertyFormData>): Promise<{ ok: boolean; message: string }> {
    try {
      const updates: any = {};
      if (data.housrUrl !== undefined) updates.housr_url = data.housrUrl;
      if (data.mmtUrl !== undefined) updates.makemytrip_url = data.mmtUrl;
      if (data.goibiboUrl !== undefined) updates.goibibo_url = data.goibiboUrl;

      const response = await apiFetch(`/properties/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(updates)
      });

      const result = await response.json();
      
      if (result.ok) {
        return { ok: true, message: 'Property updated successfully' };
      } else {
        return { ok: false, message: result.error || 'Failed to update property' };
      }
    } catch (err) {
      console.error('Error updating property:', err);
      return { ok: false, message: 'Error updating property' };
    }
  },

  // Delete (soft delete) property
  async deleteProperty(id: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await apiFetch(`/properties/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });

      const result = await response.json();
      
      if (result.ok) {
        return { ok: true, message: 'Property marked inactive (soft deleted)' };
      } else {
        return { ok: false, message: result.error || 'Failed to delete property' };
      }
    } catch (err) {
      console.error('Error deleting property:', err);
      return { ok: false, message: 'Error deleting property' };
    }
  },

  // Toggle property active status
  async togglePropertyActive(id: string): Promise<{ ok: boolean; message: string }> {
    // Get current status
    try {
      // Read the current status fresh: it is about to be flipped.
      const property = await this.getProperty(id, { fresh: true });
      if (!property) {
        return { ok: false, message: 'Property not found' };
      }

      if (property.active === null) {
        return { ok: false, message: 'Property status is unavailable.' };
      }

      const response = await apiFetch(`/properties/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !property.active })
      });

      const result = await response.json();
      
      if (result.ok) {
        return { ok: true, message: `Property ${!property.active ? 'activated' : 'deactivated'}` };
      } else {
        return { ok: false, message: result.error || 'Failed to toggle property status' };
      }
    } catch (err) {
      console.error('Error toggling property status:', err);
      return { ok: false, message: 'Error toggling property status' };
    }
  }
};

