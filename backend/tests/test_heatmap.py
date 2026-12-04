from app.hotspots.model import Source, heatmap


def test_heatmap_ignores_invalid_sigma():
    sources = [
        Source("station", "station-1", "Station", 4.4, 51.2, 10, 0),
        Source("station", "station-2", "Station", 4.4, 51.2, 10, float("nan")),
    ]

    assert heatmap(sources) == {}
