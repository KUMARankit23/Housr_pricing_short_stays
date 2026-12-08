import puppeteer from "puppeteer";
import axios from "axios";

/**
 * Quick Web Scraper to Test Real-Time Pricing Data
 * Tests if we can get real data from OTA websites without manual clicks
 */

const PROPERTIES = [
  {
    name: "Housr Q City",
    city: "Hyderabad",
    housr_url: "https://housrstays.com/property/q-city",
  },
  {
    name: "Housr Wakad",
    city: "Pune",
    housr_url: "https://housrstays.com/property/wakad",
  },
  {
    name: "HSR-1",
    city: "Bangalore",
    housr_url: "https://housrstays.com/property/hsr-1",
  },
  {
    name: "Housr 78 Madhapur",
    city: "Hyderabad",
    housr_url: "https://housrstays.com/property/78-madhapur",
  },
  {
    name: "Housr 38 Kondapur",
    city: "Hyderabad",
    housr_url: "https://housrstays.com/property/38-kondapur",
  },
  {
    name: "Vizag",
    city: "Vizag",
    housr_url: "https://housrstays.com/property/vizag",
  },
  {
    name: "Housr Coliving South City-I",
    city: "Gurugram",
    housr_url: "https://housrstays.com/property/coliving-south-city-1",
  },
  {
    name: "Housr 38 Medanta",
    city: "Gurugram",
    housr_url: "https://housrstays.com/property/38-medanta",
  },
  {
    name: "Housr Sector 42",
    city: "Gurugram",
    housr_url: "https://housrstays.com/property/sector-42",
  },
  {
    name: "Housr Phase 1",
    city: "Gurugram",
    housr_url: "https://housrstays.com/property/phase-1",
  },
  {
    name: "Housr 49 Spaze IT",
    city: "Gurugram",
    housr_url: "https://housrstays.com/property/49-spaze-it",
  },
  {
    name: "Housr 50 Sia Life",
    city: "Hyderabad",
    housr_url: "https://housrstays.com/property/50-sia-life",
  },
  {
    name: "Housr 36 Coliving",
    city: "Bangalore",
    housr_url: "https://housrstays.com/property/36-coliving",
  },
];

/**
 * Test 1: Try fetching Housr page with simple HTTP request (no browser)
 */
async function testHousrDirect(property) {
  try {
    console.log(`\n📍 Testing Housr (Direct HTTP): ${property.name}`);
    console.log(`   URL: ${property.housr_url}`);

    const response = await axios.get(property.housr_url, {
      timeout: 5000,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });

    // Check if page loaded
    if (response.status === 200) {
      console.log(`   ✅ Page loaded (Status: ${response.status})`);

      // Try to find price in HTML
      const priceMatch = response.data.match(/₹\s*([\d,]+)/);
      if (priceMatch) {
        console.log(`   💰 Found price: ${priceMatch[1]}`);
        return { success: true, price: priceMatch[1] };
      } else {
        console.log(`   ⚠️ Page loaded but price not found in HTML`);
        return { success: false, reason: "No price in HTML" };
      }
    }
  } catch (error) {
    console.log(
      `   ❌ Error: ${error.message.substring(0, 100)}`
    );
    return { success: false, reason: error.message };
  }
}

/**
 * Test 2: Try using Puppeteer (headless browser) for dynamic content
 */
async function testHousrWithBrowser(property) {
  let browser;
  try {
    console.log(`\n🌐 Testing Housr (Browser): ${property.name}`);
    console.log(`   URL: ${property.housr_url}`);

    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      timeout: 10000,
    });

    const page = await browser.newPage();
    await page.setDefaultTimeout(10000);

    // Navigate to page
    await page.goto(property.housr_url, {
      waitUntil: "networkidle2",
      timeout: 10000,
    });

    console.log(`   ✅ Page loaded in browser`);

    // Extract price using multiple selectors
    const price = await page.evaluate(() => {
      const selectors = [
        "span[class*='price']",
        "div[class*='price']",
        "p[class*='price']",
        "[data-testid*='price']",
        ".amount",
        ".cost",
        ".rate",
      ];

      for (let selector of selectors) {
        const element = document.querySelector(selector);
        if (element) {
          return element.textContent.trim();
        }
      }
      return null;
    });

    if (price) {
      console.log(`   💰 Found price: ${price}`);
      return { success: true, price };
    } else {
      console.log(`   ⚠️ Browser loaded page but couldn't find price`);
      return { success: false, reason: "No price selectors found" };
    }
  } catch (error) {
    console.log(
      `   ❌ Error: ${error.message.substring(0, 100)}`
    );
    return { success: false, reason: error.message };
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Test 3: Test MakeMyTrip search results
 */
async function testMakeMyTrip(property) {
  try {
    console.log(`\n🏨 Testing MakeMyTrip: ${property.name}`);

    const searchUrl = `https://www.makemytrip.com/hotels/`;
    console.log(`   Testing search functionality...`);

    const response = await axios.get(searchUrl, {
      timeout: 5000,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });

    if (response.status === 200) {
      console.log(`   ✅ MakeMyTrip accessible (Status: ${response.status})`);
      return { success: true, reason: "MakeMyTrip is accessible" };
    }
  } catch (error) {
    console.log(
      `   ❌ Error: ${error.message.substring(0, 100)}`
    );
    return { success: false, reason: error.message };
  }
}

/**
 * Test 4: Test Goibibo search results
 */
async function testGoibibo(property) {
  try {
    console.log(`\n🏨 Testing Goibibo: ${property.name}`);

    const searchUrl = `https://www.goibibo.com/hotels/`;
    console.log(`   Testing search functionality...`);

    const response = await axios.get(searchUrl, {
      timeout: 5000,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });

    if (response.status === 200) {
      console.log(`   ✅ Goibibo accessible (Status: ${response.status})`);
      return { success: true, reason: "Goibibo is accessible" };
    }
  } catch (error) {
    console.log(
      `   ❌ Error: ${error.message.substring(0, 100)}`
    );
    return { success: false, reason: error.message };
  }
}

/**
 * Main test runner
 */
async function runTests() {
  console.log("╔════════════════════════════════════════════════════════╗");
  console.log("║   HOUSR PRICING SCRAPER - REAL-TIME DATA TEST         ║");
  console.log("║   Testing if we can scrape prices without manual      ║");
  console.log("║   clicks for 13 properties                            ║");
  console.log("╚════════════════════════════════════════════════════════╝\n");

  console.log(`Testing ${PROPERTIES.length} properties...\n`);

  const results = {
    housrDirect: [],
    housrBrowser: [],
    makeMyTrip: [],
    goibibo: [],
  };

  // Test first 3 properties for speed
  const testProperties = PROPERTIES.slice(0, 3);

  for (const property of testProperties) {
    console.log(
      `\n${"=".repeat(60)}`
    );
    console.log(`PROPERTY: ${property.name} (${property.city})`);
    console.log("=".repeat(60));

    // Test Housr Direct
    const housrResult = await testHousrDirect(property);
    results.housrDirect.push({ property: property.name, ...housrResult });

    // Small delay
    await new Promise((resolve) => setTimeout(resolve, 1000));

    // Test OTA sites (once per batch, not per property)
    if (testProperties.indexOf(property) === 0) {
      await testMakeMyTrip(property);
      await testGoibibo(property);
    }
  }

  // Summary
  console.log(
    `\n${"=".repeat(60)}`
  );
  console.log("📊 SUMMARY");
  console.log("=".repeat(60));

  const housrSuccess = results.housrDirect.filter((r) => r.success).length;
  console.log(
    `\n✅ Housr Properties Scraped: ${housrSuccess}/${testProperties.length}`
  );
  results.housrDirect.forEach((r) => {
    if (r.success) {
      console.log(`   ✅ ${r.property}: ${r.price}`);
    } else {
      console.log(`   ❌ ${r.property}: ${r.reason}`);
    }
  });

  console.log("\n📋 VERDICT:");
  if (housrSuccess > 0) {
    console.log("✅ YES - We CAN scrape real-time pricing data!");
    console.log("   Next step: Build automated scraper service");
  } else {
    console.log("❌ NO - Direct scraping not working");
    console.log("   Need to: Use browser automation (Puppeteer)");
  }

  console.log(
    "\n💡 Recommendation:"
  );
  console.log("   1. If Housr Direct worked: Use simple HTTP scraper (fast)");
  console.log("   2. If Housr Direct failed: Use Puppeteer (slower, more reliable)");
  console.log("   3. For MakeMyTrip/Goibibo: Need browser automation");

  console.log("\n✨ Next Phase: Build 24/7 automated scraper\n");
}

// Run tests
runTests().catch(console.error);
