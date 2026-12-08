import { PricingRecord, PricingInsight } from '../types/pricing';

export const pricingService = {
  // Calculate OTA comparison
  calculateOtaComparison(records: PricingRecord[], property: string, checkin: string) {
    const filtered = records.filter(r => r.property === property && r.checkin === checkin);
    
    const comparison: Record<string, number | null> = {};
    filtered.forEach(r => {
      comparison[r.site] = r.final || null;
    });
    
    return comparison;
  },

  // Find lowest OTA price
  findLowestOta(records: PricingRecord[], property: string, checkin: string) {
    const filtered = records.filter(r => r.property === property && r.checkin === checkin && r.soldOut === 'NO');
    
    if (!filtered.length) return null;
    
    return filtered.reduce((lowest, current) => {
      const currentPrice = current.final || Infinity;
      const lowestPrice = lowest.final || Infinity;
      return currentPrice < lowestPrice ? current : lowest;
    });
  },

  // Calculate price difference from Housr
  calculateHousrDifference(housrFinal: number | undefined, otaFinal: number | undefined): number | null {
    if (housrFinal === undefined || housrFinal === null || otaFinal === undefined || otaFinal === null) {
      return null;
    }
    return otaFinal - housrFinal;
  },

  // Generate pricing insights
  generateInsights(records: PricingRecord[]): PricingInsight[] {
    const insights: PricingInsight[] = [];

    // Check for sold out properties
    const soldOut = records.filter(r => r.soldOut === 'YES');
    if (soldOut.length > 0) {
      insights.push({
        type: 'warning',
        title: 'Sold Out Properties',
        description: `${soldOut.length} property/OTA combinations are marked as sold out`,
        impact: 'high'
      });
    }

    // Check for missing prices
    const missingPrices = records.filter(r => !r.final && r.soldOut === 'NO');
    if (missingPrices.length > 0) {
      insights.push({
        type: 'warning',
        title: 'Missing Prices',
        description: `${missingPrices.length} records have missing final prices`,
        impact: 'medium'
      });
    }

    // Check for price mismatches
    const mismatches = records.filter(r => r.mismatch === 'YES');
    if (mismatches.length > 0) {
      insights.push({
        type: 'info',
        title: 'Price Validation Warnings',
        description: `${mismatches.length} records have calculation mismatches`,
        impact: 'medium'
      });
    }

    // Identify pricing opportunities
    const housrRecords = records.filter(r => r.site === 'housr' && r.final && r.soldOut === 'NO');
    const opportunities = housrRecords.filter(hr => {
      const otaRecords = records.filter(r => r.property === hr.property && r.checkin === hr.checkin && r.site !== 'housr' && r.final);
      return otaRecords.some(o => o.final! < hr.final!);
    });

    if (opportunities.length > 0) {
      insights.push({
        type: 'opportunity',
        title: 'Price Competitive Opportunities',
        description: `${opportunities.length} properties have lower OTA prices. Consider adjusting Housr pricing`,
        impact: 'high'
      });
    }

    return insights;
  },

  // Validate price data
  validatePricingRecord(record: PricingRecord): string[] {
    const warnings: string[] = [];

    if (record.soldOut === 'NO') {
      if (!record.final && record.final !== 0) {
        warnings.push('Missing final price for available property');
      }
      if (record.final === 0) {
        warnings.push('Final price is 0 - likely a data entry error');
      }
    }

    if (record.afterDiscount !== undefined && record.afterDiscount === 0 && record.afterDiscount !== null) {
      warnings.push('After discount is 0 - check discount calculation');
    }

    if (record.afterDiscount && record.taxes && record.final) {
      const computed = record.afterDiscount + record.taxes - (record.couponAmount || 0);
      if (Math.abs(computed - record.final) > 1) {
        warnings.push(`Computation mismatch: ${computed} calculated vs ${record.final} final`);
      }
    }

    return warnings;
  }
};
