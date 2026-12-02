# Blast solver — T4: Collins et al. (2017)'s Table 2 (rules 1254, 1260) — in real air (rule 1384: no verdict, the reference is a perfect gas)

13 of 39 numbers within 15 % (6 solver readings are lower bounds «≥», 0 of them beyond the domain and to be run again, rule 1276) — a count and no verdict (rule 1384 (c)). Faces blended by the positivity limiter (rules 1277–1278; first-order fall-backs without it): 0.

|  Mt | Source | Quantity                  | Collins | Solver (5 m) |  Ratio | Within | Grids 20/10/5 m             | Order | Extrapolated |
| --: | ------ | ------------------------- | ------: | -----------: | -----: | ------ | --------------------------- | ----: | -----------: |
| 0.5 | S      | peak at ground zero (kPa) |    3.81 |        4.243 |   1.11 | yes    | 4.139 / 4.173 / 4.243       |     — |            — |
| 0.5 | S      | peak at 3 z_b (kPa)       |   0.786 |        1.042 |   1.33 | no     | 0.961 / 1.058 / 1.042       |     — |            — |
| 0.5 | S      | 1 kPa range (km)          |    52.3 |       66.999 |   1.28 | no     | 62.207 / 68.066 / 66.999    |     — |            — |
| 0.5 | M      | peak at ground zero (kPa) |    5.27 |        6.752 |   1.28 | no     | 6.249 / 6.702 / 6.752       |  3.17 |        6.758 |
| 0.5 | M      | peak at 3 z_b (kPa)       |   0.811 |        1.271 |   1.57 | no     | 1.187 / 1.267 / 1.271       |  4.06 |        1.272 |
| 0.5 | M      | 1 kPa range (km)          |    54.8 |     ≥ 77.406 | ≥ 1.41 | no     | 74.442 / 77.425 / 77.406    |     — |            — |
|   5 | S      | peak at ground zero (kPa) |    21.6 |       21.863 |   1.01 | yes    | 18.223 / 20.964 / 21.863    |  1.61 |       22.302 |
|   5 | S      | peak at 3 z_b (kPa)       |    4.16 |        5.012 |   1.20 | no     | 4.825 / 4.910 / 5.012       |     — |            — |
|   5 | S      | 1 kPa range (km)          |     142 |    ≥ 170.442 | ≥ 1.20 | no     | 170.485 / 170.399 / 170.442 |     — |            — |
|   5 | S      | 10 kPa range (km)         |    18.7 |       21.222 |   1.13 | yes    | 21.012 / 21.139 / 21.222    |  0.62 |       21.376 |
|   5 | S      | 20 kPa range (km)         |    4.48 |        5.092 |   1.14 | yes    | 0.000 / 4.060 / 5.092       |  1.98 |        5.445 |
|   5 | M      | peak at ground zero (kPa) |    35.2 |       45.543 |   1.29 | no     | 37.136 / 43.347 / 45.543    |  1.50 |       46.745 |
|   5 | M      | peak at 3 z_b (kPa)       |    4.41 |        6.686 |   1.52 | no     | 6.066 / 6.431 / 6.686       |  0.52 |        7.280 |
|   5 | M      | 1 kPa range (km)          |     140 |    ≥ 170.442 | ≥ 1.22 | no     | 170.485 / 170.399 / 170.442 |     — |            — |
|   5 | M      | 10 kPa range (km)         |    22.4 |       29.350 |   1.31 | no     | 27.702 / 28.829 / 29.350    |  1.11 |       29.797 |
|   5 | M      | 20 kPa range (km)         |    11.8 |       15.414 |   1.31 | no     | 14.964 / 15.115 / 15.414    |     — |            — |
|   5 | M      | 35 kPa range (km)         |    1.16 |        6.768 |   5.83 | no     | 4.224 / 6.238 / 6.768       |  1.93 |        6.958 |
|  15 | S      | peak at ground zero (kPa) |    65.8 |       64.915 |   0.99 | yes    | 41.772 / 61.197 / 64.915    |  2.39 |       65.796 |
|  15 | S      | peak at 3 z_b (kPa)       |    11.8 |       14.242 |   1.21 | no     | 12.192 / 13.440 / 14.242    |  0.64 |       15.683 |
|  15 | S      | 1 kPa range (km)          |     257 |    ≥ 308.461 | ≥ 1.20 | no     | 308.523 / 308.400 / 308.461 |     — |            — |
|  15 | S      | 10 kPa range (km)         |    34.4 |       42.248 |   1.23 | no     | 36.047 / 38.538 / 42.248    |     — |            — |
|  15 | S      | 20 kPa range (km)         |    19.2 |       21.410 |   1.12 | yes    | 19.065 / 21.018 / 21.410    |  2.32 |       21.509 |
|  15 | S      | 35 kPa range (km)         |    11.1 |       11.584 |   1.04 | yes    | 10.809 / 11.665 / 11.584    |     — |            — |
|  15 | M      | peak at ground zero (kPa) |     143 |      221.794 |   1.55 | no     | 128.107 / 190.780 / 221.794 |  1.01 |      252.175 |
|  15 | M      | peak at 3 z_b (kPa)       |      13 |       17.555 |   1.35 | no     | 15.076 / 16.701 / 17.555    |  0.93 |       18.501 |
|  15 | M      | 1 kPa range (km)          |     236 |    ≥ 308.461 | ≥ 1.31 | no     | 308.523 / 308.400 / 308.461 |     — |            — |
|  15 | M      | 10 kPa range (km)         |    36.2 |       43.794 |   1.21 | no     | 40.960 / 43.263 / 43.794    |  2.12 |       43.953 |
|  15 | M      | 20 kPa range (km)         |    22.1 |       27.565 |   1.25 | no     | 24.307 / 26.442 / 27.565    |  0.93 |       28.810 |
|  15 | M      | 35 kPa range (km)         |    14.9 |       19.078 |   1.28 | no     | 15.972 / 17.795 / 19.078    |  0.51 |       22.127 |
|  50 | S      | peak at ground zero (kPa) |     116 |      111.470 |   0.96 | yes    | 63.029 / 98.169 / 111.470   |  1.40 |      119.573 |
|  50 | S      | peak at 3 z_b (kPa)       |    19.6 |       23.331 |   1.19 | no     | 18.520 / 21.394 / 23.331    |  0.57 |       27.343 |
|  50 | S      | 10 kPa range (km)         |      57 |     ≥ 68.431 | ≥ 1.20 | no     | 58.770 / 61.400 / 68.431    |     — |            — |
|  50 | S      | 20 kPa range (km)         |    32.4 |       38.099 |   1.18 | no     | 30.789 / 34.925 / 38.099    |  0.38 |       48.557 |
|  50 | S      | 35 kPa range (km)         |    20.4 |       22.075 |   1.08 | yes    | 18.881 / 21.375 / 22.075    |  1.83 |       22.347 |
|  50 | M      | peak at ground zero (kPa) |     326 |      589.659 |   1.81 | no     | 257.289 / 426.808 / 589.659 |  0.06 |     4567.092 |
|  50 | M      | peak at 3 z_b (kPa)       |    20.5 |       23.208 |   1.13 | yes    | 21.549 / 23.222 / 23.208    |     — |            — |
|  50 | M      | 10 kPa range (km)         |    54.3 |       59.744 |   1.10 | yes    | 59.444 / 59.751 / 59.744    |     — |            — |
|  50 | M      | 20 kPa range (km)         |    33.5 |       36.411 |   1.09 | yes    | 34.833 / 36.468 / 36.411    |     — |            — |
|  50 | M      | 35 kPa range (km)         |    23.3 |       25.502 |   1.09 | yes    | 23.421 / 25.327 / 25.502    |  3.45 |       25.520 |

## Sensitivity: the literal 45 m·W^(1/3) radius (static source, finest grid)

|  Mt | Quantity                  | 8.968 MJ/kg | 45 m·W^(1/3) |
| --: | ------------------------- | ----------: | -----------: |
| 0.5 | peak at ground zero (kPa) |       4.243 |        4.099 |
| 0.5 | peak at 3 z_b (kPa)       |       1.042 |        1.010 |
| 0.5 | 1 kPa range (km)          |      66.999 |       65.125 |
| 0.5 | 10 kPa range (km)         |       0.000 |        0.000 |
| 0.5 | 20 kPa range (km)         |       0.000 |        0.000 |
| 0.5 | 35 kPa range (km)         |       0.000 |        0.000 |
|   5 | peak at ground zero (kPa) |      21.863 |       20.989 |
|   5 | peak at 3 z_b (kPa)       |       5.012 |        4.687 |
|   5 | 1 kPa range (km)          |     170.442 |      170.442 |
|   5 | 10 kPa range (km)         |      21.222 |       19.403 |
|   5 | 20 kPa range (km)         |       5.092 |        3.252 |
|   5 | 35 kPa range (km)         |       0.000 |        0.000 |
|  15 | peak at ground zero (kPa) |      64.915 |       52.027 |
|  15 | peak at 3 z_b (kPa)       |      14.242 |       14.008 |
|  15 | 1 kPa range (km)          |     308.461 |      308.461 |
|  15 | 10 kPa range (km)         |      42.248 |       41.391 |
|  15 | 20 kPa range (km)         |      21.410 |       21.058 |
|  15 | 35 kPa range (km)         |      11.584 |        8.873 |
|  50 | peak at ground zero (kPa) |     111.470 |       90.511 |
|  50 | peak at 3 z_b (kPa)       |      23.331 |       22.532 |
|  50 | 1 kPa range (km)          |      68.431 |       68.431 |
|  50 | 10 kPa range (km)         |      68.431 |       67.301 |
|  50 | 20 kPa range (km)         |      38.099 |       36.850 |
|  50 | 35 kPa range (km)         |      22.075 |       19.898 |

## Real air against the ideal gas (rule 1384 (c)): the equation of state's effect

|  Mt | Source | Quantity                  | Real air | Ideal gas | Ratio |
| --: | ------ | ------------------------- | -------: | --------: | ----: |
| 0.5 | S      | peak at ground zero (kPa) |    4.243 |     4.936 | 0.860 |
| 0.5 | S      | peak at 3 z_b (kPa)       |    1.042 |     1.208 | 0.862 |
| 0.5 | S      | 1 kPa range (km)          |   66.999 |    76.641 | 0.874 |
| 0.5 | M      | peak at ground zero (kPa) |    6.752 |     7.033 | 0.960 |
| 0.5 | M      | peak at 3 z_b (kPa)       |    1.271 |     1.337 | 0.951 |
| 0.5 | M      | 1 kPa range (km)          |   77.406 |    77.406 | 1.000 |
|   5 | S      | peak at ground zero (kPa) |   21.863 |    25.845 | 0.846 |
|   5 | S      | peak at 3 z_b (kPa)       |    5.012 |     5.833 | 0.859 |
|   5 | S      | 1 kPa range (km)          |  170.442 |   170.442 | 1.000 |
|   5 | S      | 10 kPa range (km)         |   21.222 |    24.912 | 0.852 |
|   5 | S      | 20 kPa range (km)         |    5.092 |     9.239 | 0.551 |
|   5 | M      | peak at ground zero (kPa) |   45.543 |    45.809 | 0.994 |
|   5 | M      | peak at 3 z_b (kPa)       |    6.686 |     6.999 | 0.955 |
|   5 | M      | 1 kPa range (km)          |  170.442 |   170.442 | 1.000 |
|   5 | M      | 10 kPa range (km)         |   29.350 |    30.530 | 0.961 |
|   5 | M      | 20 kPa range (km)         |   15.414 |    16.082 | 0.958 |
|   5 | M      | 35 kPa range (km)         |    6.768 |     7.154 | 0.946 |
|  15 | S      | peak at ground zero (kPa) |   64.915 |    79.422 | 0.817 |
|  15 | S      | peak at 3 z_b (kPa)       |   14.242 |    16.796 | 0.848 |
|  15 | S      | 1 kPa range (km)          |  308.461 |   308.461 | 1.000 |
|  15 | S      | 10 kPa range (km)         |   42.248 |    49.185 | 0.859 |
|  15 | S      | 20 kPa range (km)         |   21.410 |    25.234 | 0.848 |
|  15 | S      | 35 kPa range (km)         |   11.584 |    14.138 | 0.819 |
|  15 | M      | peak at ground zero (kPa) |  221.794 |   211.049 | 1.051 |
|  15 | M      | peak at 3 z_b (kPa)       |   17.555 |    19.210 | 0.914 |
|  15 | M      | 1 kPa range (km)          |  308.461 |   308.461 | 1.000 |
|  15 | M      | 10 kPa range (km)         |   43.794 |    46.607 | 0.940 |
|  15 | M      | 20 kPa range (km)         |   27.565 |    29.219 | 0.943 |
|  15 | M      | 35 kPa range (km)         |   19.078 |    20.053 | 0.951 |
|  50 | S      | peak at ground zero (kPa) |  111.470 |   144.318 | 0.772 |
|  50 | S      | peak at 3 z_b (kPa)       |   23.331 |    27.751 | 0.841 |
|  50 | S      | 10 kPa range (km)         |   68.431 |    68.431 | 1.000 |
|  50 | S      | 20 kPa range (km)         |   38.099 |    43.785 | 0.870 |
|  50 | S      | 35 kPa range (km)         |   22.075 |    26.536 | 0.832 |
|  50 | M      | peak at ground zero (kPa) |  589.659 |   531.229 | 1.110 |
|  50 | M      | peak at 3 z_b (kPa)       |   23.208 |    26.002 | 0.893 |
|  50 | M      | 10 kPa range (km)         |   59.744 |    64.587 | 0.925 |
|  50 | M      | 20 kPa range (km)         |   36.411 |    39.146 | 0.930 |
|  50 | M      | 35 kPa range (km)         |   25.502 |    27.438 | 0.929 |
