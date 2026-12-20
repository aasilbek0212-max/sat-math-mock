/* Why each wrong answer is tempting: one short note per wrong option, in the same order as the template's "wrong" list.
   A template whose wrong list changes length (filtered or picked at random) has no entry here, so its choices simply show no note. */
'use strict';
module.exports = {
  // ---------------- Algebra ----------------
  'alg-distribute': ['Only the x-term was multiplied by the outside number; the constant must be multiplied too.', 'The outside number was added to the constant instead of multiplied.', 'The x-coefficient changed. Distributing gives the outside number times x, so it stays the same.'],
  'alg-solve-paren': ['After dividing, the constant was added instead of subtracted.', 'The constant was subtracted before dividing. The number outside multiplies the whole parentheses, so divide first.', 'Forgot to divide by the number outside the parentheses.'],
  'alg-value-of-multiple': ['This is x. The question asks for a multiple of x.', 'The fraction in front of x was never undone before multiplying.', 'The constant was added back in after it had already been subtracted away.'],
  'alg-solve-for': ['Subtracted instead of dividing. The parentheses multiply a, so divide by them.', 'The fraction is upside down: a is x divided by the rest, not the rest divided by x.', 'Multiplied by the factor instead of dividing by it.'],
  'alg-ratio-scale': ['Forgot to divide by the number under y.', 'Forgot to multiply by the value of x/y.', 'Multiplied by the bottom number instead of dividing, and left out the top number.'],
  'alg-string-cut': ['This is y, the other part. The question asks for x.', 'Took the extra length off the total but never split the rest between the two parts.', 'Multiplied the whole length instead of setting up x + y equal to the total.'],
  'alg-no-solution': ['Matched the x-coefficient inside the parentheses without multiplying it by the number outside.', 'Added the outside number instead of multiplying when distributing.', 'Matched the constants. For no solution the x-terms must match and the constants must differ.'],
  'alg-infinite-solutions': ['Forgot the extra x-term outside the parentheses when finding p.', 'Found p but left out q.', 'Added the numbers inside the parentheses without distributing.'],
  'sys-solve': ['This is the value of the other variable.', 'This is x + y, not the variable the question asks for.', 'Right size, wrong sign: check the sign when you solve.'],
  'sys-tickets': ['This is the count of the other kind.', 'Divided all the money by one price, as if every item cost the same.', 'Divided the money by the two prices added together, which does not give either count.'],
  'sys-infinite': ['Forgot to multiply by the scale factor between the two equations.', 'Found r but left out s.', 'Found s but left out r.'],
  'lin-slope-points': ['Run over rise. The change in y goes on top.', 'Added the coordinates instead of subtracting them.', 'Right size, wrong sign: subtract in the same order on top and bottom.'],
  'lin-two-values': ['Used only the slope times x and forgot the starting value.', 'Went one step too far along the line.', 'Added the change in x as if the slope were 1.'],
  'lin-graph-eq': ['The slope has the wrong sign: check whether the line goes up or down from left to right.', 'The y-intercept has the wrong sign: check where the line crosses the y-axis.', 'Rise and run are swapped in the slope.'],
  'lin-table': ['Used the change in f(x) between rows without dividing by the change in x.', 'Swapped the slope and the y-intercept.', 'Used the first value in the table as the y-intercept, but that is f at the first x, not at x = 0.'],
  'lin-model-word': ['Swapped the starting amount and the rate.', 'The starting amount is multiplied by the time instead of the rate.', 'The rate has the wrong sign: check whether the amount grows or shrinks.'],
  'lin-intercepts': ['Used the y-intercept twice instead of adding the x-intercept.', 'Right size, wrong sign.', 'Added the coefficients instead of finding the intercepts.'],
  'ineq-budget': ['The sign is backwards: "has $X to spend" means at most X, so use less than or equal to.', 'The prices are on the wrong items.', 'The prices are on the wrong items, and the sign is backwards.'],
  'ineq-greatest-int': ['This is the bound itself or one past it, which the strict inequality does not allow.', 'Right size, wrong sign.', 'Moved the terms across with the wrong signs, so the bound is the opposite of what it should be.'],
  'ineq-max-items': ['One box too many: rounding up breaks the weight limit.', 'Forgot to take off the worker\'s weight.', 'Added the worker\'s weight instead of taking it off.'],
  'ineq-range': ['Added the weight per cubic foot instead of multiplying.', 'Subtracted instead of multiplying.', 'Divided instead of multiplying.'],
  // ---------------- Advanced math ----------------
  'adv-expand': ['Left out the two middle products (outer and inner).', 'Added the constants for the middle term instead of finding the outer and inner products.', 'Sign mistakes in the middle and last terms.'],
  'adv-combine': ['Added the x-terms instead of subtracting: the minus sign applies to the whole second parentheses.', 'Right size, wrong sign: subtract in the order written.', 'This is the constant term, not the coefficient b.'],
  'adv-gcf': ['Lost the last term: when you factor the whole number out, a 1 is left behind.', 'Left the whole number inside the parentheses: after factoring it out, a 1 is left, not the number.', 'Factored the wrong things out of each term; distribute it back to check.'],
  'adv-zeros-cubic': ['Right size, wrong sign: when the leading coefficient is 1, a is minus the sum of the zeros and c is minus their product.', 'This is the other coefficient.', 'This is the other coefficient with the wrong sign.'],
  'adv-factor-theorem': ['The sign is backwards: if p(k) = 0, the factor is x minus k.', 'Used p(0), the y-intercept, as if it were a zero.', 'Used p(0), the y-intercept, as if it were a zero.'],
  'adv-rational-sum': ['Added the tops and the bottoms separately, which is not how fractions add.', 'Kept the common denominator but added the numerators as 1 + 1.', 'Multiplied the constants in the numerator instead of adding them.'],
  'exp-laws': ['Multiplied the first two exponents instead of adding them.', 'Added the bottom exponent instead of subtracting it.', 'Multiplied and divided the exponents instead of adding and subtracting.'],
  'exp-rational': ['The fraction is upside down: the power goes on top and the root goes on the bottom.', 'Multiplied the power and the root.', 'Added the power and the root.'],
  'exp-radical-eq': ['This is the extraneous solution: it makes the right side negative, and a square root can\'t be negative.', 'This is the number subtracted from x, not a solution.', 'Added the two solutions of the squared equation.', 'Multiplied the two solutions of the squared equation.'],
  'fn-evaluate': ['Forgot to square the input.', 'Lost the sign: a negative number squared is positive.', 'Squared the coefficient along with the input.'],
  'fn-solve-input': ['Put the output into the function instead of solving for the input.', 'This is the output, not the input c.', 'Right size, wrong sign.'],
  'fn-transform': ['Shifted the wrong way: f(x minus h) moves the graph right, so put x minus h into f.', 'Subtracted h from the output instead of from the input.', 'The vertical shift has the wrong sign.'],
  'fn-define-word': ['Added the number instead of multiplying x by (x plus the number).', 'Multiplied x by x plus 1, then added the number.', 'Added the number once more after multiplying.'],
  'expo-doubling': ['Raised the starting number to the power, instead of multiplying it by the growth factor raised to the power.', 'This is decay: dividing each day, not multiplying.', 'This adds the same amount each day (linear), but the number multiplies.'],
  'expo-percent': ['The percent change goes the wrong way: growth uses 1 plus the rate, decay uses 1 minus the rate.', 'Used the rate alone as the factor, which would shrink it almost to zero each year.', 'Wrote the percent as a whole number instead of a decimal.'],
  'expo-interpret': ['Missed the exponent t divided by the number of hours: the change happens once every that many hours.', 'Mixed up the factor and the time period, and treated the change as adding.', 'Treated the starting amount as an amount added each time.'],
  'expo-two-points': ['Multiplied a and b instead of adding them.', 'Used the first value of f(x) in place of a.', 'Divided the outputs but did not account for how far apart the inputs are.'],
  'expo-equivalent': ['Halved the factor instead of taking its square root.', 'Squared the factor, which gives the change every two years.', 'Halved the starting amount, which changes the value at time 0.'],
  'quad-solve': ['This is the other solution with its sign flipped: solve each factor equal to 0.', 'Read a coefficient of the equation as if it were a solution.', 'Read the constant term as if it were a solution.'],
  'quad-vertex-x': ['Right size, wrong sign: the vertex is at minus b over 2a.', 'Forgot the 2 in minus b over 2a.', 'This is the y-intercept, not the x-value of the vertex.'],
  'quad-one-solution': ['Forgot the 2: one solution means k squared equals 4ac, so k is 2 times the square root of ac.', 'Used 4ac without taking the square root.', 'A guess near half the answer; set the discriminant to 0 instead.'],
  'quad-projectile': ['This is the time when the object is launched, not a height.', 'This is the gravity coefficient, not a height.', 'This is the starting speed, not the starting height.'],
  'quad-sum-roots': ['Right size, wrong sign.', 'Used the other formula: the sum is minus b over a, the product is c over a.', 'Forgot to divide by a.'],
  'quad-line-parabola': ['The y-value has the wrong sign: a square can\'t be negative.', 'Mixed up the slope and the shift.', 'Moved the wrong way from the vertex.'],
  'quad-vertex-form': ['The shift has the wrong sign: the vertex at x = h gives (x minus h).', 'Kept the original constant, but completing the square changes it.', 'The constant has the wrong sign.'],
  'quad-zeros-a': ['Forgot to multiply by a.', 'Right size, wrong sign.', 'Added the zeros and doubled them, which is not how b is found.'],
  'adv-abs-value': ['Counted only one of the two solutions.', 'Used the number on the right side instead of finding both solutions.', 'Thought the two solutions cancel; they are centered on the shift, not on 0.'],
  'lin-perpendicular': ['Added the slope times x instead of subtracting it when solving for the intercept.', 'Used the wrong slope: parallel lines share a slope, perpendicular slopes are negative reciprocals.', 'This is the y-intercept of line p, not line q.', 'Right size, wrong sign.', 'Swapped x and y when using the point.'],
  'lin-interpret': (g) => /^The amount, in dollars, of/.test(g.answer)
    ? ['This describes the number multiplied by the variable, which is the rate.', 'The number on its own is charged once, not for one unit.', 'This number is the fixed amount, not a count.']
    : ['This describes the number on its own, which is the fixed amount.', 'The rate is added once per unit, not once in total.', 'This turns the rate upside down.'],
  // ---------------- Problem-solving and data analysis ----------------
  'pct-of': ['Divided by the percent instead of multiplying by it as a decimal.', 'Moved the decimal point one place too few: the percent must be divided by 100.', 'This is what is left after taking the percent away.'],
  'pct-successive': ['Added and subtracted the percents, but the second change is a percent of the new price.', 'Swapped the increase and the decrease.', 'Applied the changes in the wrong directions.'],
  'pct-original': ['Added the percent back to the sale price, but the discount was taken from the larger original price.', 'Took the discount off a second time.', 'Added the percent number as if it were dollars.'],
  'pct-chain': ['Added the percents instead of multiplying them.', 'Divided the percents instead of multiplying them.', 'Subtracted the percents instead of multiplying them.'],
  'ratio-recipe': ['Added the scale factor instead of multiplying.', 'Multiplied by an extra factor: only scale by how many times bigger the batch is.', 'Set up the proportion upside down.'],
  'unit-speed': ['Divided by 3.6 instead of multiplying: kilometers per hour is the bigger number here.', 'Multiplied by 60 only, which changes seconds to minutes but not meters to kilometers.', 'Mixed up the conversion: multiply by 3,600 seconds per hour and divide by 1,000 meters per kilometer.'],
  'unit-area': ['Multiplied by 3 once; square units need 3 times 3.', 'Multiplied by 3 twice but added instead of multiplying.', 'Divided instead of multiplying: square feet is the bigger number.'],
  'unit-density': ['Divided by the area of one face instead of by the volume.', 'Divided by the edge length instead of by the volume.', 'Multiplied the mass and the volume instead of dividing.'],
  'prob-table': ['Used the whole table as the denominator; the condition limits it to one row or column.', 'Used the wrong row or column as the denominator.', 'Counted the other group in the numerator.'],
  'prob-simple': ['Divided by the other marbles only; the denominator is all the marbles.', 'This is the chance of not getting that color.', 'Assumed each color is equally likely, but the counts are different.'],
  'stat-mean-add': ['This is the new mean, not the added score.', 'Treated the new mean as halfway between the old mean and the added score.', 'An arithmetic slip: new mean times the new count, minus the old mean times the old count.'],
  'stat-median-freq': ['Took the middle row of the table; the frequencies decide where the middle value is.', 'This is the mean, not the median.', 'This is the mode, the most frequent value.'],
  'stat-outlier': ['Backwards: an outlier pulls the mean much more than the median.', 'An outlier changes the mean and median by different amounts.', 'Removing a large value makes the mean go down, not up.'],
  'stat-sd-compare': ['This set\'s values are closer to the center, so its spread is smaller.', 'The values are spread differently, even if the centers match.', 'You can compare spread just by seeing how far the values are from the center.'],
  'scatter-predict': ['Read too high: use the line, not a nearby point.', 'Read too low: use the line, not a nearby point.', 'Read from the wrong x-value.'],
  'scatter-slope-meaning': ['This describes the y-intercept, not the slope.', 'Used the y-intercept as the amount of change.', 'Turned the slope upside down.'],
  'study-margin': ['A sample estimate is never exact; the margin of error gives a range.', 'The sample was from one city, so it says nothing about every city.', 'This is outside the range the margin of error gives.'],
  'study-sampling': ['Students in the computer lab may be more interested in robotics than others.', 'Volunteers choose themselves, which biases the sample.', 'The math team is a small group that doesn\'t represent all students.'],
  // ---------------- Geometry and trigonometry ----------------
  'geo-parallel-angles': ['This is the supplement: decide whether the two angles are equal or add up to 180.', 'Treated the angle as if it were part of a right angle.', 'Subtracted 45 for no reason the figure supports.'],
  'geo-triangle-sum': ['This is angle B (k times x), not x.', 'This is angle C (x plus the number), not x.', 'Left out the constant in angle C when adding the angles.'],
  'geo-similar': ['Used DB instead of the whole side AB in the ratio.', 'Added lengths instead of using the ratio of similar sides.', 'Set up the ratio upside down.'],
  'geo-special-right': (g) => /isosceles/.test(g.stem)
    ? ['The square root of 3 goes with 30-60-90 triangles, not 45-45-90.', 'Doubled the leg; that is the hypotenuse of a 30-60-90 triangle.', 'Divided by the square root of 2 instead of multiplying.']
    : ['The square root of 2 goes with 45-45-90 triangles.', 'This is the hypotenuse, not the longer leg.', 'Divided by the square root of 3 instead of multiplying.'],
  'geo-pythag': (g) => /hypotenuse of length/.test(g.stem)
    ? ['Subtracted the lengths instead of their squares.', 'Added the lengths instead of subtracting their squares.', 'Added the squares; for a leg, subtract them.']
    : ['Added the legs instead of their squares.', 'Subtracted the squares; for the hypotenuse, add them.', 'Averaged the legs.'],
  'trig-ratio': ['The ratio is upside down.', 'Used the side next to the angle where the opposite side belongs, or the other way around.', 'Used tangent where a different ratio was asked for.', 'Used tangent of the other angle.', 'Put the hypotenuse on top; sine and cosine are never more than 1.'],
  'trig-complement': ['Subtracted the k-terms instead of adding them when making the angles add up to 90.', 'This is the first angle, not k.', 'This is the second angle, not k.'],
  'circle-eq-radius': ['This is r squared. Take the square root.', 'Used the constant in the equation as the radius without completing the square.', 'Added the center coordinates; that is not the radius.'],
  'circle-point': ['This is the radius, not the y-coordinate.', 'The sign is backwards.', 'Added the radius to the y-coordinate; the point is level with the center.'],
  'circle-basic': (g) => /circumference/.test(g.stem)
    ? ['This is the radius, not the diameter.', 'Doubled the diameter.', 'Squared the radius; that belongs to area.']
    : ['Used the radius, not its square.', 'Used 2 times the radius; that belongs to circumference.', 'Used 4 times the radius instead of the radius squared.'],
  'circle-arc': ['Used the radius instead of the diameter: arc length is the angle over 360 times 2 pi r.', 'Used the area formula instead of the circumference.', 'Converted the angle to radians but forgot to multiply by the radius.'],
  'geo-radians': ['Doubled: pi radians is 180 degrees, not 360.', 'Halved: pi radians is 180 degrees.', 'Multiplied by the denominator instead of dividing by it.'],
  'vol-cylinder': (g) => /prism/.test(g.stem)
    ? ['Added the dimensions instead of multiplying.', 'This is the surface area.', 'This is the area of the base only.']
    : /cone/.test(g.stem)
      ? ['Forgot the one third in the cone formula.', 'This is part of the side area, not the volume.', 'Used the radius instead of the radius squared.']
      : ['Used the radius instead of the radius squared.', 'This is the side area of the cylinder, not the volume.', 'Mixed up the cylinder and cone formulas.'],
  'vol-scale': ['Scaled by k once; area scales by k squared and volume by k cubed.', 'Used the wrong power: area uses k squared, volume uses k cubed.', 'Added the scale factor instead of multiplying.'],
  'area-rect': ['Added length and width; that is half the perimeter.', 'Squared the length instead of multiplying length by width.', 'Doubled the area.'],
  'geo-sphere': ['Used the diameter as the radius.', 'This is the surface area formula.', 'Forgot the four thirds.'],
  'geo-isosceles': ['This is angle J, the top angle.', 'This is the two base angles together.', 'Divided by 4 instead of finding half of what is left.'],
  'geo-inscribed': ['This is the central angle; the inscribed angle is half of it.', 'Subtracted from 180 instead of halving.', 'This is the other arc, not the angle.'],
};
