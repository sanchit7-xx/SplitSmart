from rest_framework.views import exception_handler


def custom_exception_handler(exc, context):
    """Return consistent JSON error envelopes while preserving DRF status codes."""
    response = exception_handler(exc, context)
    if response is None:
        return None

    detail = None
    if isinstance(response.data, dict):
        if 'detail' in response.data:
            detail = response.data['detail']
        elif 'non_field_errors' in response.data:
            errors = response.data['non_field_errors']
            detail = errors[0] if isinstance(errors, list) and errors else str(errors)
        else:
            first_key = next(iter(response.data), None)
            if first_key:
                first_val = response.data[first_key]
                if isinstance(first_val, list) and first_val:
                    detail = f'{first_key}: {first_val[0]}'
                else:
                    detail = f'{first_key}: {first_val}'
    elif isinstance(response.data, list) and response.data:
        detail = str(response.data[0])

    response.data = {
        'error': True,
        'status_code': response.status_code,
        'message': str(detail) if detail else 'Request failed.',
        'errors': response.data,
    }
    return response
