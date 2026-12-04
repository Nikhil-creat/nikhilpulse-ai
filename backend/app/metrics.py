from prometheus_client import Counter, Gauge, Histogram

HTTP_LATENCY = Histogram("np_http_request_seconds", "API latency", ["method", "path", "status"])
VISION_FPS = Gauge("np_vision_inference_fps", "Client landmark inference FPS")
VISION_LATENCY = Histogram("np_vision_analysis_seconds", "Server landmark analysis time")
LLM_LATENCY = Histogram("np_llm_request_seconds", "LLM latency", ["provider"])
LLM_TOKENS = Counter("np_llm_tokens_total", "LLM tokens", ["provider"])
LLM_ERRORS = Counter("np_llm_errors_total", "LLM failures", ["provider"])
