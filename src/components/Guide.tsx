/** "How to read this page": the methods and caveats behind the numbers. */
export function Guide() {
  return (
    <section className="card guide" id="guide" aria-labelledby="guide-title">
      <h2 id="guide-title">How to read this page</h2>

      <details open>
        <summary>Why compare returns instead of prices?</summary>
        <p>
          Almost everything rises over decades, so two price charts can look "correlated" even when the assets have
          nothing to do with each other. This is called spurious correlation. The correlation numbers here use returns
          instead: the percentage change from one period to the next (log returns). For interest and inflation rates,
          which are already percentages, they use the change in the rate (for example, inflation going from 3.0% to
          3.4% is a change of +0.4 points).
        </p>
      </details>

      <details>
        <summary>Daily, weekly or monthly?</summary>
        <p>
          Prices are sampled at the end of each period, and only periods where both assets have data are compared.
          Daily returns pick up short-term co-movement and give the most data points. Monthly returns are less noisy
          and work for assets that only report monthly, like home prices and CPI. A pair is never compared more often
          than its least frequent asset reports. Assets that trade in different time zones or on different days
          (Bitcoin trades on weekends) can look less correlated at a daily frequency than at weekly or monthly.
        </p>
      </details>

      <details>
        <summary>Reading the numbers</summary>
        <dl>
          <dt>Pearson r</dt>
          <dd>
            From −1 to +1. +1 means the two always move together in proportion, −1 means they always move opposite, and
            0 means no linear relationship. As a rule of thumb, |r| below 0.1 is negligible, 0.1–0.3 weak, 0.3–0.5
            moderate, 0.5–0.7 strong and above 0.7 very strong.
          </dd>
          <dt>Spearman ρ</dt>
          <dd>
            The same idea, computed on ranks instead of values, so a few extreme days (crashes, squeezes) matter less.
            If it differs a lot from Pearson, outliers are driving the result.
          </dd>
          <dt>R²</dt>
          <dd>r squared: the share of one asset's variation that lines up with the other's. r = 0.3 is only 9%.</dd>
          <dt>p-value</dt>
          <dd>
            How surprising a correlation this strong would be if the true correlation were zero. Below 0.05 is called
            "statistically significant". With thousands of daily observations even tiny correlations become
            significant, so look at the size of r too.
          </dd>
          <dt>95% range</dt>
          <dd>
            A confidence interval for r: the range of correlations consistent with the data. Narrow with lots of data,
            wide with little.
          </dd>
        </dl>
      </details>

      <details>
        <summary>Rolling correlation and lead/lag</summary>
        <p>
          Relationships change. The rolling chart recomputes the correlation over the trailing year at each date. The
          stock-bond relationship, for example, has flipped sign more than once. The lead/lag chart shifts one asset's
          returns by a number of periods to see whether one tends to move first. Bars inside the gray band are within
          what chance alone typically produces, and with many lags tested, an occasional bar outside it is expected
          too.
        </p>
      </details>

      <details>
        <summary>Reading currencies</summary>
        <p>
          An exchange rate is the price of one currency in another. "EUR/USD = 1.10" means one euro costs 1.10 US
          dollars. Markets quote some currencies the other way round (USD/JPY = 158 means 158 yen per dollar), so to
          keep things consistent every currency here is shown as <strong>US dollars per one unit</strong>: the yen is
          about $0.0063. A rising line always means that currency got stronger against the dollar.
        </p>
        <p>
          The US Dollar Index works the opposite way: it measures the dollar against a basket of currencies, so it rises
          when the dollar strengthens. Expect it to correlate negatively with the individual currencies. The Chinese
          yuan is managed by China's central bank and was pegged to the dollar from 1994 to 2005, so it moves much less
          than the others.
        </p>
      </details>

      <details>
        <summary>Earnings and household income</summary>
        <p>
          Household income is only measured once a year, through surveys. US median household income (Census) is
          before taxes; EU median household income (Eurostat) is after taxes and adjusted for household size, in
          euros. Because the two are defined differently, compare their growth (the "growth of 100" view), not their
          levels. Yearly data gives only a few dozen points, so correlations with it are rough, and the latest year is
          published with a lag of one to two years.
        </p>
        <p>
          The wage series come more often: US average hourly earnings (monthly) and the euro-area wage index
          (quarterly). They measure individual workers' pay rather than household income, but give far more data
          points for correlations. A pair is compared at the frequency of its least frequent asset, and the rolling
          window grows to 3 years for quarterly data and 10 years for yearly data.
        </p>
      </details>

      <details>
        <summary>Inflation rates and inflation adjustment</summary>
        <p>
          The inflation rates are the headline measures: the percentage change in consumer prices from a year earlier,
          CPI for the US and HICP for the euro area. The Consumer Price Index entry is the underlying price level
          itself.
        </p>
        <p>
          "Adjust for inflation" divides each price by the Consumer Price Index (CPI) and expresses it in dollars of the
          latest CPI month. This changes long-run growth a lot and correlations a little. Interest rates, CPI itself and
          euro-denominated series (EU earnings) aren't adjusted, since US inflation doesn't apply to them. CPI is monthly and starts in 1947, so earlier prices are dropped while the adjustment is on.
        </p>
      </details>

      <details>
        <summary>Caveats</summary>
        <ul>
          <li>Correlation is not causation. Two assets can move together because both respond to something else.</li>
          <li>Past relationships often break down, especially in crises, when many correlations jump toward 1.</li>
          <li>
            The S&amp;P 500 and Nasdaq series are price indices without dividends. TLT includes them (total return).
          </li>
          <li>
            Home prices (Case-Shiller) are smoothed and published with a lag, which understates their volatility and
            short-term correlations.
          </li>
          <li>Data comes from FRED and Yahoo Finance and may contain errors or later revisions.</li>
        </ul>
      </details>
    </section>
  )
}
